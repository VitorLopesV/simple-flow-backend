import { describe, expect, it } from 'vitest'

import { RemoverTransacoesCartaoEmLote } from '../../../../src/application/use-cases/cartoes/RemoverTransacoesCartaoEmLote'
import type { TransacaoCartao } from '../../../../src/domain/entities/Fatura'
import { NotFoundError, SerieAlteradaError } from '../../../../src/domain/errors/DomainError'
import { criarFaturaRepositoryFake } from '../../../helpers/repositoriosFake'

const USER_ID = 'user-1'
const CARTAO_ID = 'cartao-1'

function transacao(sobrescritas: Partial<TransacaoCartao> = {}): TransacaoCartao {
  return {
    id: 't1',
    cartaoId: CARTAO_ID,
    faturaId: 'fatura-set',
    descricao: 'Streaming',
    valor: 40,
    data: '2026-09-03',
    categoriaId: 'cat-fixa',
    tipo: 'LAZER',
    parcelaAtual: 1,
    totalParcelas: 1,
    recorrente: false,
    criadoEm: '2026-09-03T12:00:00.000Z',
    atualizadoEm: '2026-09-03T12:00:00.000Z',
    serieId: null,
    editadoManualmente: false,
    ...sobrescritas,
  }
}

function criarRepositorio(existentes: TransacaoCartao[], seguintesPorSerie: Record<string, TransacaoCartao[]> = {}) {
  const repositorio = criarFaturaRepositoryFake()
  repositorio.listarTransacoesPorIds.mockResolvedValue(existentes)
  repositorio.listarTransacoesSeguintesDaSerie.mockImplementation(async (_u, serieId) => seguintesPorSerie[serieId] ?? [])
  repositorio.removerTransacoes.mockResolvedValue(undefined)
  repositorio.marcarSeriesDeTransacoesEncerradas.mockResolvedValue(undefined)
  return repositorio
}

describe('RemoverTransacoesCartaoEmLote', () => {
  it('avulsas: remove todas numa só chamada, sem encerrar série', async () => {
    const repositorio = criarRepositorio([transacao({ id: 'a' }), transacao({ id: 'b' })])

    await new RemoverTransacoesCartaoEmLote(repositorio).execute(USER_ID, CARTAO_ID, ['a', 'b'])

    expect(repositorio.listarTransacoesPorIds).toHaveBeenCalledWith(USER_ID, ['a', 'b'])
    expect(repositorio.removerTransacoes).toHaveBeenCalledTimes(1)
    expect(repositorio.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['a', 'b'])
    expect(repositorio.marcarSeriesDeTransacoesEncerradas).not.toHaveBeenCalled()
  })

  it('404 sem escrever quando alguma transação não existe para o usuário', async () => {
    const repositorio = criarRepositorio([transacao({ id: 'a' })])

    const promessa = new RemoverTransacoesCartaoEmLote(repositorio).execute(USER_ID, CARTAO_ID, ['a', 'b'])

    await expect(promessa).rejects.toBeInstanceOf(NotFoundError)
    expect(repositorio.removerTransacoes).not.toHaveBeenCalled()
  })

  it('404 sem escrever quando alguma transação é de outro cartão', async () => {
    const repositorio = criarRepositorio([transacao({ id: 'a' }), transacao({ id: 'b', cartaoId: 'outro' })])

    await expect(
      new RemoverTransacoesCartaoEmLote(repositorio).execute(USER_ID, CARTAO_ID, ['a', 'b']),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repositorio.removerTransacoes).not.toHaveBeenCalled()
  })

  it('séries: leva os meses seguintes de cada uma e encerra todas de uma vez', async () => {
    const repositorio = criarRepositorio(
      [
        transacao({ id: 'a', serieId: 's1', recorrente: true }),
        transacao({ id: 'b', serieId: 's2', recorrente: true }),
        transacao({ id: 'c' }),
      ],
      {
        s1: [transacao({ id: 'a-out', serieId: 's1', data: '2026-10-03' })],
        s2: [transacao({ id: 'b-out', serieId: 's2', data: '2026-10-05' })],
      },
    )

    await new RemoverTransacoesCartaoEmLote(repositorio).execute(USER_ID, CARTAO_ID, ['a', 'b', 'c'])

    expect(repositorio.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['a', 'b', 'c', 'a-out', 'b-out'])
    expect(repositorio.marcarSeriesDeTransacoesEncerradas).toHaveBeenCalledWith(USER_ID, ['s1', 's2'], true)
  })

  it('duas transações da mesma série: consulta uma vez, a partir da mais antiga, sem repetir ids', async () => {
    const repositorio = criarRepositorio(
      [
        transacao({ id: 'nov', serieId: 's1', recorrente: true, data: '2026-11-03' }),
        transacao({ id: 'set', serieId: 's1', recorrente: true, data: '2026-09-03' }),
      ],
      { s1: [transacao({ id: 'out', serieId: 's1', data: '2026-10-03' }), transacao({ id: 'nov', serieId: 's1', data: '2026-11-03' })] },
    )

    await new RemoverTransacoesCartaoEmLote(repositorio).execute(USER_ID, CARTAO_ID, ['nov', 'set'])

    expect(repositorio.listarTransacoesSeguintesDaSerie).toHaveBeenCalledTimes(1)
    expect(repositorio.listarTransacoesSeguintesDaSerie).toHaveBeenCalledWith(USER_ID, 's1', '2026-09-03')
    expect(repositorio.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['nov', 'set', 'out'])
    expect(repositorio.marcarSeriesDeTransacoesEncerradas).toHaveBeenCalledWith(USER_ID, ['s1'], true)
  })

  it('mês seguinte alterado em qualquer série: SerieAlteradaError com os meses, sem escrever; com confirmar, remove', async () => {
    const repositorio = criarRepositorio(
      [transacao({ id: 'a', serieId: 's1', recorrente: true }), transacao({ id: 'b', serieId: 's2', recorrente: true })],
      {
        s1: [transacao({ id: 'a-out', data: '2026-10-03', editadoManualmente: true })],
        s2: [transacao({ id: 'b-dez', data: '2026-12-03', editadoManualmente: true })],
      },
    )
    const useCase = new RemoverTransacoesCartaoEmLote(repositorio)

    const promessa = useCase.execute(USER_ID, CARTAO_ID, ['a', 'b'])

    await expect(promessa).rejects.toBeInstanceOf(SerieAlteradaError)
    await expect(promessa).rejects.toMatchObject({ detalhes: { mesesAfetados: ['2026-10', '2026-12'] } })
    expect(repositorio.removerTransacoes).not.toHaveBeenCalled()
    expect(repositorio.marcarSeriesDeTransacoesEncerradas).not.toHaveBeenCalled()

    await useCase.execute(USER_ID, CARTAO_ID, ['a', 'b'], { confirmar: true })
    expect(repositorio.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['a', 'b', 'a-out', 'b-dez'])
  })
})
