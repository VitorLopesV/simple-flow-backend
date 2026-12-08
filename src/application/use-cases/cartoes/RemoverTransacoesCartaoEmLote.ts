import { SerieAlteradaError } from '../../../domain/errors/DomainError'
import type { OpcoesDeEncerramento } from '../../../domain/entities/Recorrencia'
import type { FaturaRepository } from '../../../domain/repositories/FaturaRepository'
import type { ID } from '../../../shared/types/common'
import { mesesAlterados } from '../../../shared/utils/recorrencia'
import { buscarTransacoesDoCartao, listarSeguintesDasSeries } from './transacoesEmLote'

/**
 * Mesma regra de `RemoverTransacaoCartao` para cada transação do lote: as de série
 * levam junto os meses seguintes (os anteriores ficam) e encerram a série. Se algum
 * mês seguinte de qualquer série foi alterado, nada é removido sem `confirmar`. Toda
 * a validação acontece antes da primeira escrita.
 */
export class RemoverTransacoesCartaoEmLote {
  constructor(private readonly faturaRepository: FaturaRepository) {}

  async execute(userId: ID, cartaoId: ID, ids: ID[], opcoes: OpcoesDeEncerramento = {}): Promise<void> {
    const transacoes = await buscarTransacoesDoCartao(this.faturaRepository, userId, cartaoId, ids)
    const { serieIds, seguintes } = await listarSeguintesDasSeries(this.faturaRepository, userId, transacoes)

    const alterados = mesesAlterados(seguintes)
    if (alterados.length > 0 && !opcoes.confirmar) throw new SerieAlteradaError(alterados)

    const remover = new Set([...ids, ...seguintes.map((transacao) => transacao.id)])
    await this.faturaRepository.removerTransacoes(userId, [...remover])
    if (serieIds.length > 0) await this.faturaRepository.marcarSeriesDeTransacoesEncerradas(userId, serieIds, true)
  }
}
