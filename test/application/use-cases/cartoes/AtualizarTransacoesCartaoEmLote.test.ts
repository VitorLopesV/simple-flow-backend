import { describe, expect, it } from 'vitest'

import { AtualizarTransacoesCartaoEmLote } from '../../../../src/application/use-cases/cartoes/AtualizarTransacoesCartaoEmLote'
import type { TransacaoCartao } from '../../../../src/domain/entities/Fatura'
import { NotFoundError, SerieAlteradaError, ValidationError } from '../../../../src/domain/errors/DomainError'
import { CATEGORIAS, criarCategoriaRepositoryFake, criarFaturaRepositoryFake } from '../../../helpers/repositoriosFake'

const USER_ID = 'user-1'
const CARTAO_ID = 'cartao-1'

function transacao(sobrescritas: Partial<TransacaoCartao> = {}): TransacaoCartao {
  return {
    id: 't1',
    cartaoId: CARTAO_ID,
    faturaId: 'fatura-set',
    descricao: 'Mercado',
    valor: 200,
    data: '2026-09-15',
    categoriaId: CATEGORIAS.despesaVariavel.id,
    tipo: 'ALIMENTACAO',
    parcelaAtual: 1,
    totalParcelas: 1,
    recorrente: false,
    criadoEm: '2026-09-15T12:00:00.000Z',
    atualizadoEm: '2026-09-15T12:00:00.000Z',
    serieId: null,
    editadoManualmente: false,
    ...sobrescritas,
  }
}

function montar(existentes: TransacaoCartao[], seguintesPorSerie: Record<string, TransacaoCartao[]> = {}) {
  const faturaRepository = criarFaturaRepositoryFake()
  faturaRepository.listarTransacoesPorIds.mockResolvedValue(existentes)
  faturaRepository.listarTransacoesSeguintesDaSerie.mockImplementation(async (_u, serieId) => seguintesPorSerie[serieId] ?? [])
  faturaRepository.removerTransacoes.mockResolvedValue(undefined)
  faturaRepository.marcarSeriesDeTransacoesEncerradas.mockResolvedValue(undefined)
  // Devolve as linhas pedidas já com o que foi gravado, como o banco faria.
  faturaRepository.atualizarTransacoesEmLote.mockImplementation(async (_u, ids, campos) =>
    existentes
      .filter((t) => ids.includes(t.id))
      .map((t) => ({
        ...t,
        ...(campos.categoriaId && { categoriaId: campos.categoriaId }),
        ...(campos.tipo && { tipo: campos.tipo }),
        ...(campos.recorrente !== undefined && { recorrente: campos.recorrente }),
        ...(campos.editadoManualmente !== undefined && { editadoManualmente: campos.editadoManualmente }),
      })),
  )
  const useCase = new AtualizarTransacoesCartaoEmLote(faturaRepository, criarCategoriaRepositoryFake())
  return { faturaRepository, useCase }
}

describe('AtualizarTransacoesCartaoEmLote', () => {
  it('muda só o tipo de várias numa escrita em lote e as marca como editadas', async () => {
    const { faturaRepository, useCase } = montar([transacao({ id: 'a' }), transacao({ id: 'b' })])

    const resultado = await useCase.execute(USER_ID, CARTAO_ID, { ids: ['a', 'b'], tipo: 'LAZER' })

    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledTimes(1)
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['a', 'b'], {
      categoriaId: undefined,
      tipo: 'LAZER',
      editadoManualmente: true,
    })
    expect(resultado.map((t) => [t.id, t.tipo, t.editadoManualmente])).toEqual([
      ['a', 'LAZER', true],
      ['b', 'LAZER', true],
    ])
    expect(faturaRepository.removerTransacoes).not.toHaveBeenCalled()
  })

  it('não regrava nem marca as que já estão com o valor pedido, e devolve todas na ordem dos ids', async () => {
    const { faturaRepository, useCase } = montar([transacao({ id: 'a', tipo: 'LAZER' }), transacao({ id: 'b' })])

    const resultado = await useCase.execute(USER_ID, CARTAO_ID, { ids: ['a', 'b'], tipo: 'LAZER' })

    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['b'], expect.anything())
    expect(resultado.map((t) => [t.id, t.editadoManualmente])).toEqual([
      ['a', false],
      ['b', true],
    ])
  })

  it('nada mudou: não escreve', async () => {
    const { faturaRepository, useCase } = montar([transacao({ id: 'a', tipo: 'LAZER' })])

    const resultado = await useCase.execute(USER_ID, CARTAO_ID, { ids: ['a'], tipo: 'LAZER' })

    expect(faturaRepository.atualizarTransacoesEmLote).not.toHaveBeenCalled()
    expect(resultado).toHaveLength(1)
  })

  it('troca categoria para outra de saída sem mexer na recorrência de fixa para fixa', async () => {
    const { faturaRepository, useCase } = montar([transacao({ id: 'a', recorrente: true, serieId: 's1', categoriaId: 'x' })])

    await useCase.execute(USER_ID, CARTAO_ID, { ids: ['a'], categoriaId: CATEGORIAS.despesaFixa.id })

    expect(faturaRepository.listarTransacoesSeguintesDaSerie).not.toHaveBeenCalled()
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['a'], {
      categoriaId: CATEGORIAS.despesaFixa.id,
      tipo: undefined,
      editadoManualmente: true,
    })
  })

  it('404 sem escrever quando alguma transação não existe ou é de outro cartão', async () => {
    const ausente = montar([transacao({ id: 'a' })])
    await expect(ausente.useCase.execute(USER_ID, CARTAO_ID, { ids: ['a', 'b'], tipo: 'LAZER' })).rejects.toBeInstanceOf(
      NotFoundError,
    )
    expect(ausente.faturaRepository.atualizarTransacoesEmLote).not.toHaveBeenCalled()

    const outroCartao = montar([transacao({ id: 'a' }), transacao({ id: 'b', cartaoId: 'outro' })])
    await expect(
      outroCartao.useCase.execute(USER_ID, CARTAO_ID, { ids: ['a', 'b'], tipo: 'LAZER' }),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(outroCartao.faturaRepository.atualizarTransacoesEmLote).not.toHaveBeenCalled()
  })

  it('422 quando a categoria não existe ou não é de saída', async () => {
    for (const categoriaId of ['inexistente', CATEGORIAS.rendaFixa.id]) {
      const { faturaRepository, useCase } = montar([transacao({ id: 'a' })])

      await expect(useCase.execute(USER_ID, CARTAO_ID, { ids: ['a'], categoriaId })).rejects.toBeInstanceOf(ValidationError)
      expect(faturaRepository.atualizarTransacoesEmLote).not.toHaveBeenCalled()
    }
  })

  it('categoria não fixa desliga a recorrência, remove os meses seguintes e encerra as séries', async () => {
    const { faturaRepository, useCase } = montar(
      [
        transacao({ id: 'a', recorrente: true, serieId: 's1', categoriaId: CATEGORIAS.despesaFixa.id }),
        transacao({ id: 'b', recorrente: true, serieId: 's2', categoriaId: CATEGORIAS.despesaFixa.id }),
        transacao({ id: 'c' }),
      ],
      {
        s1: [transacao({ id: 'a-out', serieId: 's1', data: '2026-10-15' })],
        s2: [transacao({ id: 'b-out', serieId: 's2', data: '2026-10-15' })],
      },
    )

    const resultado = await useCase.execute(USER_ID, CARTAO_ID, { ids: ['a', 'b', 'c'], categoriaId: CATEGORIAS.investimento.id })

    expect(faturaRepository.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['a-out', 'b-out'])
    expect(faturaRepository.marcarSeriesDeTransacoesEncerradas).toHaveBeenCalledWith(USER_ID, ['s1', 's2'], true)
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledTimes(2)
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['a', 'b'], {
      categoriaId: CATEGORIAS.investimento.id,
      tipo: undefined,
      editadoManualmente: true,
      recorrente: false,
    })
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['c'], {
      categoriaId: CATEGORIAS.investimento.id,
      tipo: undefined,
      editadoManualmente: true,
    })
    expect(resultado.map((t) => [t.id, t.recorrente])).toEqual([
      ['a', false],
      ['b', false],
      ['c', false],
    ])
  })

  it('recorrente sem série só desliga a recorrência, sem consultar nem remover meses', async () => {
    const { faturaRepository, useCase } = montar([transacao({ id: 'a', recorrente: true })])

    await useCase.execute(USER_ID, CARTAO_ID, { ids: ['a'], categoriaId: CATEGORIAS.investimento.id })

    expect(faturaRepository.listarTransacoesSeguintesDaSerie).not.toHaveBeenCalled()
    expect(faturaRepository.removerTransacoes).not.toHaveBeenCalled()
    expect(faturaRepository.marcarSeriesDeTransacoesEncerradas).not.toHaveBeenCalled()
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['a'], expect.objectContaining({ recorrente: false }))
  })

  it('mês seguinte alterado: SerieAlteradaError sem escrever; com confirmar, segue', async () => {
    const { faturaRepository, useCase } = montar(
      [transacao({ id: 'a', recorrente: true, serieId: 's1', categoriaId: CATEGORIAS.despesaFixa.id })],
      { s1: [transacao({ id: 'a-out', serieId: 's1', data: '2026-10-15', editadoManualmente: true })] },
    )
    const edicao = { ids: ['a'], categoriaId: CATEGORIAS.despesaVariavel.id }

    const promessa = useCase.execute(USER_ID, CARTAO_ID, edicao)

    await expect(promessa).rejects.toBeInstanceOf(SerieAlteradaError)
    await expect(promessa).rejects.toMatchObject({ detalhes: { mesesAfetados: ['2026-10'] } })
    expect(faturaRepository.removerTransacoes).not.toHaveBeenCalled()
    expect(faturaRepository.atualizarTransacoesEmLote).not.toHaveBeenCalled()

    await useCase.execute(USER_ID, CARTAO_ID, edicao, { confirmar: true })
    expect(faturaRepository.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['a-out'])
  })

  it('duas da mesma série: um mês selecionado que é seguinte do outro some junto e fica fora da resposta', async () => {
    const { faturaRepository, useCase } = montar(
      [
        transacao({ id: 'set', recorrente: true, serieId: 's1', data: '2026-09-15', categoriaId: CATEGORIAS.despesaFixa.id }),
        transacao({ id: 'out', recorrente: true, serieId: 's1', data: '2026-10-15', categoriaId: CATEGORIAS.despesaFixa.id }),
      ],
      { s1: [transacao({ id: 'out', serieId: 's1', data: '2026-10-15' })] },
    )

    const resultado = await useCase.execute(USER_ID, CARTAO_ID, { ids: ['set', 'out'], categoriaId: CATEGORIAS.despesaVariavel.id })

    expect(faturaRepository.listarTransacoesSeguintesDaSerie).toHaveBeenCalledTimes(1)
    expect(faturaRepository.listarTransacoesSeguintesDaSerie).toHaveBeenCalledWith(USER_ID, 's1', '2026-09-15')
    expect(faturaRepository.removerTransacoes).toHaveBeenCalledWith(USER_ID, ['out'])
    expect(faturaRepository.atualizarTransacoesEmLote).toHaveBeenCalledWith(USER_ID, ['set'], expect.anything())
    expect(resultado.map((t) => t.id)).toEqual(['set'])
  })
})
