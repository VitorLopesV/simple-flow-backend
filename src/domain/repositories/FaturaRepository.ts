import type {
  CartaoComFatura,
  FaturaFiltro,
  TransacaoCartao,
  TransacaoCartaoEmLote,
  TransacaoCartaoPayload,
} from '../entities/Fatura'
import type { ControleDeSerie } from '../entities/Recorrencia'
import type { ID, Periodo } from '../../shared/types/common'

/**
 * Fatura que vence dentro de um período, já com o total consolidado — é a forma
 * como o cartão aparece na aba Saídas (uma saída derivada por fatura, ver
 * `SupabaseSaidaRepository.listarDoPeriodo`).
 */
export interface FaturaComoSaida {
  faturaId: ID
  cartaoId: ID
  cartaoNome: string
  categoriaId: ID
  vencimento: string
  total: number
  paga: boolean
  pagoEm: string | null
  /** Transações que compõem `total` — o dashboard usa para detalhar os gastos de cartão por tipo e por categoria. */
  transacoes: TransacaoCartao[]
}

export interface DatasDaFatura {
  /** Competência (YYYY-MM) da fatura à qual a transação pertence. */
  competencia: string
  /** Datas já calculadas pelo caller (regra de negócio fica na use-case, não no repositório). */
  fechamento: string
  vencimento: string
}

export interface FaturaRepository {
  listarComFaturas(userId: ID, filtro: FaturaFiltro): Promise<CartaoComFatura[]>
  /** Faturas que vencem no período — cada uma vira uma saída derivada na aba Saídas. */
  listarVencendoNoPeriodo(userId: ID, periodo: Periodo): Promise<FaturaComoSaida[]>
  /** Lançamentos com data de compra no período, independente da fatura em que caem. */
  listarTransacoesDoPeriodo(userId: ID, periodo: Periodo): Promise<TransacaoCartao[]>
  pagar(userId: ID, faturaId: ID): Promise<void>
  buscarTransacaoPorId(userId: ID, id: ID): Promise<TransacaoCartao | null>
  /** Faz upsert da fatura da competência (criando-a como ABERTA se não existir) e insere a transação. */
  criarTransacao(
    userId: ID,
    cartaoId: ID,
    payload: TransacaoCartaoPayload,
    datas: DatasDaFatura,
    controle?: Partial<ControleDeSerie>,
  ): Promise<TransacaoCartao>
  /** Move a transação para a fatura da nova competência quando a data muda de mês. */
  atualizarTransacao(
    userId: ID,
    id: ID,
    payload: TransacaoCartaoPayload,
    datas: DatasDaFatura,
    /** Campos ausentes mantêm o valor gravado. */
    controle?: Partial<ControleDeSerie>,
  ): Promise<TransacaoCartao>
  removerTransacao(userId: ID, id: ID): Promise<void>
  /** Transações da série nos meses seguintes ao da `data` (da mais antiga para a mais nova). */
  listarTransacoesSeguintesDaSerie(userId: ID, serieId: ID, data: string): Promise<TransacaoCartao[]>
  /** Remove as transações e recalcula o total de cada fatura afetada. */
  removerTransacoes(userId: ID, ids: ID[]): Promise<void>
  /** Transações do usuário com esses ids (as inexistentes ou de outro usuário simplesmente não voltam). */
  listarTransacoesPorIds(userId: ID, ids: ID[]): Promise<TransacaoCartao[]>
  /** Aplica os mesmos campos às transações numa única escrita (`.in('id', ids)`) e devolve as atualizadas. */
  atualizarTransacoesEmLote(userId: ID, ids: ID[], campos: TransacaoCartaoEmLote): Promise<TransacaoCartao[]>
  /** Série encerrada não é continuada pelo job de geração do mês seguinte. */
  marcarSerieDeTransacoesEncerrada(userId: ID, serieId: ID, encerrada: boolean): Promise<void>
  /** Versão em lote de `marcarSerieDeTransacoesEncerrada` — uma escrita para todas as séries. */
  marcarSeriesDeTransacoesEncerradas(userId: ID, serieIds: ID[], encerrada: boolean): Promise<void>
}
