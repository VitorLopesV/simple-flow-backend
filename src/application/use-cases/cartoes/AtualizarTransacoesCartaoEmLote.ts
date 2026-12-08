import { ValidationError, SerieAlteradaError } from '../../../domain/errors/DomainError'
import type { SaidaTipo } from '../../../domain/entities/Saida'
import type { TransacaoCartao } from '../../../domain/entities/Fatura'
import type { OpcoesDeEncerramento } from '../../../domain/entities/Recorrencia'
import type { CategoriaRepository } from '../../../domain/repositories/CategoriaRepository'
import type { FaturaRepository } from '../../../domain/repositories/FaturaRepository'
import type { ID } from '../../../shared/types/common'
import { categoriaPermiteRecorrencia, mesesAlterados } from '../../../shared/utils/recorrencia'
import { buscarTransacoesDoCartao, listarSeguintesDasSeries } from './transacoesEmLote'

export interface EdicaoEmLote {
  ids: ID[]
  categoriaId?: ID
  tipo?: SaidaTipo
}

/**
 * Aplica a mesma categoria e/ou o mesmo tipo a várias transações de um cartão — só
 * esses dois campos mudam em lote. As regras de série são as de `AtualizarTransacaoCartao`:
 * mudar para uma categoria não fixa desliga a recorrência (remove os meses seguintes,
 * com `confirmar` se algum foi alterado) e as transações que mudaram ficam marcadas
 * como `editadoManualmente`. Toda a validação acontece antes da primeira escrita.
 */
export class AtualizarTransacoesCartaoEmLote {
  constructor(
    private readonly faturaRepository: FaturaRepository,
    private readonly categoriaRepository: CategoriaRepository,
  ) {}

  async execute(
    userId: ID,
    cartaoId: ID,
    edicao: EdicaoEmLote,
    opcoes: OpcoesDeEncerramento = {},
  ): Promise<TransacaoCartao[]> {
    const { ids, categoriaId, tipo } = edicao
    const transacoes = await buscarTransacoesDoCartao(this.faturaRepository, userId, cartaoId, ids)

    let permiteRecorrencia = true
    if (categoriaId) {
      const categoria = await this.categoriaRepository.buscarPorId(userId, categoriaId)
      if (categoria?.movimento !== 'SAIDA') throw new ValidationError('Categoria inválida.')
      permiteRecorrencia = categoriaPermiteRecorrencia(categoria)
    }

    // Recorrente indo para categoria não fixa: desliga a recorrência (e encerra a série).
    const desligam = transacoes.filter((transacao) => transacao.recorrente && !permiteRecorrencia)
    const { serieIds, seguintes } = await listarSeguintesDasSeries(
      this.faturaRepository,
      userId,
      desligam,
    )
    const alterados = mesesAlterados(seguintes)
    if (alterados.length > 0 && !opcoes.confirmar) throw new SerieAlteradaError(alterados)

    const removidos = new Set(seguintes.map((transacao) => transacao.id))
    const idsDesligam = new Set(desligam.map((transacao) => transacao.id))
    const mudou = (transacao: TransacaoCartao) =>
      idsDesligam.has(transacao.id) ||
      (categoriaId !== undefined && categoriaId !== transacao.categoriaId) ||
      (tipo !== undefined && tipo !== transacao.tipo)

    const restantes = transacoes.filter((transacao) => !removidos.has(transacao.id))
    const idsParaDesligar = restantes.filter((t) => idsDesligam.has(t.id)).map((t) => t.id)
    const idsParaAtualizar = restantes.filter((t) => mudou(t) && !idsDesligam.has(t.id)).map((t) => t.id)

    // Escritas: só depois de toda a validação.
    if (seguintes.length > 0) {
      await this.faturaRepository.removerTransacoes(
        userId,
        seguintes.map((transacao) => transacao.id),
      )
    }
    if (serieIds.length > 0) await this.faturaRepository.marcarSeriesDeTransacoesEncerradas(userId, serieIds, true)

    const atualizadas = new Map<ID, TransacaoCartao>()
    const campos = { categoriaId, tipo, editadoManualmente: true }
    if (idsParaDesligar.length > 0) {
      const linhas = await this.faturaRepository.atualizarTransacoesEmLote(userId, idsParaDesligar, {
        ...campos,
        recorrente: false,
      })
      linhas.forEach((linha) => atualizadas.set(linha.id, linha))
    }
    if (idsParaAtualizar.length > 0) {
      const linhas = await this.faturaRepository.atualizarTransacoesEmLote(userId, idsParaAtualizar, campos)
      linhas.forEach((linha) => atualizadas.set(linha.id, linha))
    }

    return restantes.map((transacao) => atualizadas.get(transacao.id) ?? transacao)
  }
}
