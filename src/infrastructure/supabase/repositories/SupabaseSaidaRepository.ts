import type { SupabaseClient } from '@supabase/supabase-js'

import { NotFoundError } from '../../../domain/errors/DomainError'
import type { ControleDeSerie } from '../../../domain/entities/Recorrencia'
import type { Saida, SaidaPayload, SaidaResumo } from '../../../domain/entities/Saida'
import type { FaturaComoSaida } from '../../../domain/repositories/FaturaRepository'
import type { SaidaFiltro, SaidaRepository } from '../../../domain/repositories/SaidaRepository'
import type { ID, Paginated, Periodo } from '../../../shared/types/common'
import { agruparPorTipo } from '../../../shared/utils/agrupamento'
import { faixaDaPagina, montarPaginado } from '../../../shared/utils/paginacao'
import { addMeses, dataAtual, limitesDoMes, mesAnterior, paraCompetencia, paraPeriodo } from '../../../shared/utils/periodo'
import { inicioDoMesSeguinte } from '../../../shared/utils/recorrencia'
import { correspondeASituacao } from '../../../shared/utils/situacao'
import type { Database } from '../database.types'
import { paraLinhaDeControle } from './controleDeSerie'
import { SupabaseFaturaRepository } from './SupabaseFaturaRepository'

type SaidaRow = Database['public']['Tables']['saidas']['Row']

function paraSaida(row: SaidaRow): Saida {
  return {
    id: row.id,
    descricao: row.descricao,
    valor: Number(row.valor),
    data: row.data,
    categoriaId: row.categoria_id,
    tipo: row.tipo as Saida['tipo'],
    status: row.status as Saida['status'],
    vencimento: row.vencimento,
    pagoEm: row.pago_em,
    formaPagamento: row.forma_pagamento as Saida['formaPagamento'],
    cartaoId: row.cartao_id,
    recorrente: row.recorrente,
    observacao: row.observacao,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
    automatica: row.automatica,
    serieId: row.serie_id,
    editadoManualmente: row.editado_manualmente,
  }
}

/**
 * Fatura de cartão vista como saída: os débitos ficam no cartão (aba Cartões) e é a
 * fatura inteira que entra na aba Saídas, com o valor sempre lido ao vivo — nunca
 * duplicado/persistido, então qualquer mudança nos débitos aparece aqui sozinha.
 * `automatica` marca a linha como não editável/removível fora da aba Cartões.
 */
function paraSaidaDeFatura(fatura: FaturaComoSaida): Saida {
  return {
    id: `sai_fat_${fatura.faturaId}`,
    descricao: `Fatura – ${fatura.cartaoNome}`,
    valor: fatura.total,
    data: fatura.vencimento,
    categoriaId: fatura.categoriaId,
    tipo: 'CONTA',
    status: fatura.paga ? 'PAGO' : 'PENDENTE',
    vencimento: fatura.vencimento,
    pagoEm: fatura.pagoEm,
    formaPagamento: 'CARTAO_CREDITO',
    cartaoId: fatura.cartaoId,
    recorrente: true,
    observacao: null,
    criadoEm: '',
    atualizadoEm: '',
    automatica: true,
    serieId: null,
    editadoManualmente: false,
  }
}

function paraLinha(payload: SaidaPayload) {
  return {
    descricao: payload.descricao,
    valor: payload.valor,
    data: payload.data,
    categoria_id: payload.categoriaId,
    tipo: payload.tipo,
    status: payload.status,
    vencimento: payload.vencimento ?? null,
    pago_em: payload.pagoEm ?? null,
    forma_pagamento: payload.formaPagamento,
    cartao_id: payload.cartaoId ?? null,
    recorrente: payload.recorrente,
    observacao: payload.observacao ?? null,
  }
}

/**
 * Recebe um client Supabase escopado no JWT do usuário — o RLS já restringe as
 * queries ao próprio usuário; o filtro explícito por userId é defesa em profundidade.
 */
export class SupabaseSaidaRepository implements SaidaRepository {
  private readonly faturaRepository: SupabaseFaturaRepository

  constructor(private readonly supabase: SupabaseClient<Database>) {
    this.faturaRepository = new SupabaseFaturaRepository(supabase)
  }

  /**
   * Saídas do período + uma saída derivada por fatura de cartão que vence no mês (ver
   * `paraSaidaDeFatura`), da mais recente para a mais antiga. Recorrências já são
   * registros reais (ver `ControleDeSerie`) — inclusive as do cartão, que entram pela
   * fatura do mês seguinte. Público porque o dashboard (`SupabaseDashboardRepository`)
   * reusa esta mesma leitura mês a mês.
   */
  async listarDoPeriodo(userId: ID, periodo: Periodo): Promise<Saida[]> {
    const { inicio, fim } = limitesDoMes(periodo)

    const [doPeriodo, faturas] = await Promise.all([
      this.supabase.from('saidas').select('*').eq('user_id', userId).gte('data', inicio).lte('data', fim),
      this.faturaRepository.listarVencendoNoPeriodo(userId, periodo),
    ])

    if (doPeriodo.error) throw doPeriodo.error

    return [...doPeriodo.data.map(paraSaida), ...faturas.map(paraSaidaDeFatura)].sort((a, b) =>
      b.data.localeCompare(a.data),
    )
  }

  async listarPendentesVencendoEntre(userId: ID, inicio: string, fim: string): Promise<Saida[]> {
    // A janela pode cruzar vários meses (o sino olha semanas para trás): as faturas são lidas por mês de
    // vencimento, todos os meses entre as pontas, e recortadas depois.
    const meses: Periodo[] = []
    for (let mes = paraPeriodo(inicio.slice(0, 7)); paraCompetencia(mes) <= fim.slice(0, 7); mes = addMeses(mes, 1)) meses.push(mes)

    const [saidas, ...faturasPorMes] = await Promise.all([
      this.supabase
        .from('saidas')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'PENDENTE')
        .gte('vencimento', inicio)
        .lte('vencimento', fim),
      ...meses.map((mes) => this.faturaRepository.listarVencendoNoPeriodo(userId, mes)),
    ])

    if (saidas.error) throw saidas.error

    const faturas = faturasPorMes
      .flat()
      .filter((fatura) => !fatura.paga && fatura.vencimento >= inicio && fatura.vencimento <= fim)

    return [...saidas.data.map(paraSaida), ...faturas.map(paraSaidaDeFatura)].sort(
      (a, b) => a.vencimento!.localeCompare(b.vencimento!) || a.descricao.localeCompare(b.descricao),
    )
  }

  async listar(userId: ID, filtro: SaidaFiltro): Promise<Paginated<Saida>> {
    const todas = await this.listarDoPeriodo(userId, filtro.periodo)
    const busca = filtro.busca?.toLocaleLowerCase()
    const hoje = dataAtual(new Date())

    const filtradas = todas
      .filter((saida) => !filtro.categoriaId || saida.categoriaId === filtro.categoriaId)
      .filter((saida) => !filtro.status || correspondeASituacao(saida, filtro.status, hoje))
      .filter(
        (saida) =>
          !busca ||
          saida.descricao.toLocaleLowerCase().includes(busca) ||
          (saida.observacao ?? '').toLocaleLowerCase().includes(busca),
      )

    const [de, ate] = faixaDaPagina(filtro.page, filtro.pageSize)
    return montarPaginado(filtradas.slice(de, ate + 1), filtro.page, filtro.pageSize, filtradas.length)
  }

  async resumo(userId: ID, periodo: Periodo): Promise<SaidaResumo> {
    const [doPeriodo, doMesAnterior, categorias] = await Promise.all([
      this.listarDoPeriodo(userId, periodo),
      this.listarDoPeriodo(userId, mesAnterior(periodo)),
      this.supabase.from('categorias').select('id, nome, cor'),
    ])

    if (categorias.error) throw categorias.error

    const categoriaPorId = new Map(categorias.data.map((categoria) => [categoria.id, categoria]))
    const total = doPeriodo.reduce((soma, saida) => soma + saida.valor, 0)
    const totalPago = doPeriodo.filter((saida) => saida.status === 'PAGO').reduce((soma, saida) => soma + saida.valor, 0)
    const totalPendente = total - totalPago
    const totalMesAnterior = doMesAnterior.reduce((soma, saida) => soma + saida.valor, 0)

    const agrupado = new Map<string, number>()
    for (const saida of doPeriodo) {
      agrupado.set(saida.categoriaId, (agrupado.get(saida.categoriaId) ?? 0) + saida.valor)
    }

    const porCategoria = [...agrupado.entries()]
      .map(([categoriaId, valor]) => {
        const categoria = categoriaPorId.get(categoriaId)
        return {
          categoriaId,
          nome: categoria?.nome ?? 'Sem categoria',
          cor: categoria?.cor ?? '#94a3b8',
          total: valor,
        }
      })
      .sort((a, b) => b.total - a.total)

    return {
      total,
      quantidade: doPeriodo.length,
      media: doPeriodo.length ? total / doPeriodo.length : 0,
      totalPago,
      totalPendente,
      totalMesAnterior,
      porCategoria,
      porTipo: agruparPorTipo(doPeriodo),
    }
  }

  async buscarPorId(userId: ID, id: ID): Promise<Saida | null> {
    const { data, error } = await this.supabase
      .from('saidas')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle()

    if (error) throw error
    return data ? paraSaida(data) : null
  }

  async criar(userId: ID, payload: SaidaPayload, controle?: Partial<ControleDeSerie>): Promise<Saida> {
    const { data, error } = await this.supabase
      .from('saidas')
      .insert({ ...paraLinha(payload), ...paraLinhaDeControle(controle), user_id: userId })
      .select('*')
      .single()

    if (error) throw error
    return paraSaida(data)
  }

  async atualizar(userId: ID, id: ID, payload: SaidaPayload, controle?: Partial<ControleDeSerie>): Promise<Saida> {
    const { data, error } = await this.supabase
      .from('saidas')
      .update({ ...paraLinha(payload), ...paraLinhaDeControle(controle) })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle()

    if (error) throw error
    if (!data) throw new NotFoundError('Saída')
    return paraSaida(data)
  }

  async remover(userId: ID, id: ID): Promise<void> {
    const { data, error } = await this.supabase
      .from('saidas')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle()

    if (error) throw error
    if (!data) throw new NotFoundError('Saída')
  }

  async listarSeguintesDaSerie(userId: ID, serieId: ID, data: string): Promise<Saida[]> {
    const { data: linhas, error } = await this.supabase
      .from('saidas')
      .select('*')
      .eq('user_id', userId)
      .eq('serie_id', serieId)
      .gte('data', inicioDoMesSeguinte(data))
      .order('data', { ascending: true })

    if (error) throw error
    return linhas.map(paraSaida)
  }

  async removerVarios(userId: ID, ids: ID[]): Promise<void> {
    const { error } = await this.supabase.from('saidas').delete().eq('user_id', userId).in('id', ids)
    if (error) throw error
  }

  async marcarSerieEncerrada(userId: ID, serieId: ID, encerrada: boolean): Promise<void> {
    const { error } = await this.supabase
      .from('saidas')
      .update({ serie_encerrada: encerrada })
      .eq('user_id', userId)
      .eq('serie_id', serieId)
    if (error) throw error
  }
}
