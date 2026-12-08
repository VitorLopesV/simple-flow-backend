import { NotFoundError } from '../../../domain/errors/DomainError'
import type { TransacaoCartao } from '../../../domain/entities/Fatura'
import type { FaturaRepository } from '../../../domain/repositories/FaturaRepository'
import type { ID } from '../../../shared/types/common'

/**
 * Carrega as transações do lote e exige que todas existam, sejam do usuário e do
 * cartão da rota. Qualquer uma fora disso derruba o lote inteiro (404) antes de
 * qualquer escrita — não revelamos qual id falhou.
 */
export async function buscarTransacoesDoCartao(
  faturaRepository: FaturaRepository,
  userId: ID,
  cartaoId: ID,
  ids: ID[],
): Promise<TransacaoCartao[]> {
  const encontradas = await faturaRepository.listarTransacoesPorIds(userId, ids)
  const porId = new Map(encontradas.map((transacao) => [transacao.id, transacao]))

  const ordenadas = ids.map((id) => porId.get(id))
  if (ordenadas.some((transacao) => !transacao || transacao.cartaoId !== cartaoId)) {
    throw new NotFoundError('Transação do cartão')
  }
  return ordenadas as TransacaoCartao[]
}

/**
 * Meses seguintes de cada série tocada pelo lote. Quando duas transações do lote são
 * da mesma série, vale a mais antiga: os "seguintes" dela já incluem a outra.
 */
export async function listarSeguintesDasSeries(
  faturaRepository: FaturaRepository,
  userId: ID,
  transacoes: TransacaoCartao[],
): Promise<{ serieIds: ID[]; seguintes: TransacaoCartao[] }> {
  const maisAntigaPorSerie = new Map<ID, string>()
  for (const transacao of transacoes) {
    if (!transacao.serieId) continue
    const atual = maisAntigaPorSerie.get(transacao.serieId)
    if (atual === undefined || transacao.data < atual) maisAntigaPorSerie.set(transacao.serieId, transacao.data)
  }

  const listas = await Promise.all(
    [...maisAntigaPorSerie].map(([serieId, data]) =>
      faturaRepository.listarTransacoesSeguintesDaSerie(userId, serieId, data),
    ),
  )
  return { serieIds: [...maisAntigaPorSerie.keys()], seguintes: listas.flat() }
}
