import { vi } from 'vitest'

import type { Categoria } from '../../src/domain/entities/Categoria'
import type { AreaRepository } from '../../src/domain/repositories/AreaRepository'
import type { AuthService } from '../../src/domain/repositories/AuthService'
import type { CartaoRepository } from '../../src/domain/repositories/CartaoRepository'
import type { CategoriaRepository } from '../../src/domain/repositories/CategoriaRepository'
import type { DashboardRepository } from '../../src/domain/repositories/DashboardRepository'
import type { EntradaRepository } from '../../src/domain/repositories/EntradaRepository'
import type { FaturaRepository } from '../../src/domain/repositories/FaturaRepository'
import type { NavegacaoRepository } from '../../src/domain/repositories/NavegacaoRepository'
import type { PerfilRepository } from '../../src/domain/repositories/PerfilRepository'
import type { OcorrenciaRotinaRepository } from '../../src/domain/repositories/OcorrenciaRotinaRepository'
import type { RecompensaPadraoRepository } from '../../src/domain/repositories/RecompensaPadraoRepository'
import type { SprintRepository } from '../../src/domain/repositories/SprintRepository'
import type { SaidaRepository } from '../../src/domain/repositories/SaidaRepository'
import type { ItemRotinaRepository } from '../../src/domain/repositories/ItemRotinaRepository'
import type { SuperTaskRepository } from '../../src/domain/repositories/SuperTaskRepository'
import type { TarefaRepository } from '../../src/domain/repositories/TarefaRepository'

/**
 * Implementações falsas das interfaces do domínio, com cada método espionado — os
 * use-cases são testados isolados da infraestrutura, sem o client Supabase.
 */

export function criarEntradaRepositoryFake() {
  return {
    listar: vi.fn(),
    resumo: vi.fn(),
    listarDoPeriodo: vi.fn(),
    buscarPorId: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    remover: vi.fn(),
    listarSeguintesDaSerie: vi.fn(),
    removerVarios: vi.fn(),
    marcarSerieEncerrada: vi.fn(),
  } satisfies EntradaRepository
}

export function criarSaidaRepositoryFake() {
  return {
    listar: vi.fn(),
    resumo: vi.fn(),
    listarDoPeriodo: vi.fn(),
    listarPendentesVencendoEntre: vi.fn(),
    buscarPorId: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    remover: vi.fn(),
    listarSeguintesDaSerie: vi.fn(),
    removerVarios: vi.fn(),
    marcarSerieEncerrada: vi.fn(),
  } satisfies SaidaRepository
}

export function criarAreaRepositoryFake() {
  return {
    listar: vi.fn(),
    buscarPorId: vi.fn(),
    buscarPorNome: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    remover: vi.fn(),
    contarTarefas: vi.fn(),
    contarTarefasNoSprintAberto: vi.fn(),
    moverTarefas: vi.fn(),
    removerTarefas: vi.fn(),
  } satisfies AreaRepository
}

export function criarItemRotinaRepositoryFake() {
  return {
    listar: vi.fn(),
    buscarPorId: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    remover: vi.fn(),
  } satisfies ItemRotinaRepository
}

export function criarTarefaRepositoryFake() {
  return {
    listar: vi.fn(),
    listarDoDia: vi.fn(),
    buscarPorId: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    definirSprint: vi.fn(),
    concluir: vi.fn(),
    mover: vi.fn(),
    definirArquivamento: vi.fn(),
    remover: vi.fn(),
    listarDasSuperTasks: vi.fn(),
    definirSuperTask: vi.fn(),
    moverDaSuperTask: vi.fn(),
    soltarDaSuperTask: vi.fn(),
    removerDaSuperTask: vi.fn(),
  } satisfies TarefaRepository
}

export function criarSuperTaskRepositoryFake() {
  return {
    listar: vi.fn(),
    buscarPorId: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    mover: vi.fn(),
    definirConclusao: vi.fn(),
    definirArquivamento: vi.fn(),
    remover: vi.fn(),
  } satisfies SuperTaskRepository
}

export function criarCartaoRepositoryFake() {
  return {
    listar: vi.fn(),
    buscarPorId: vi.fn(),
    criar: vi.fn(),
    atualizar: vi.fn(),
    remover: vi.fn(),
  } satisfies CartaoRepository
}

export function criarFaturaRepositoryFake() {
  return {
    listarComFaturas: vi.fn(),
    listarVencendoNoPeriodo: vi.fn(),
    listarTransacoesDoPeriodo: vi.fn(),
    pagar: vi.fn(),
    buscarTransacaoPorId: vi.fn(),
    criarTransacao: vi.fn(),
    atualizarTransacao: vi.fn(),
    removerTransacao: vi.fn(),
    listarTransacoesSeguintesDaSerie: vi.fn(),
    removerTransacoes: vi.fn(),
    marcarSerieDeTransacoesEncerrada: vi.fn(),
    listarTransacoesPorIds: vi.fn(),
    atualizarTransacoesEmLote: vi.fn(),
    marcarSeriesDeTransacoesEncerradas: vi.fn(),
  } satisfies FaturaRepository
}

/** Categorias do sistema, uma por natureza — o que os use-cases consultam para validar a recorrência. */
export const CATEGORIAS = {
  despesaFixa: { id: 'cat-fixa', nome: 'Despesa Fixa', tipo: 'CONTA_FIXA', movimento: 'SAIDA', cor: '#6366f1', userId: null },
  despesaVariavel: { id: 'cat-var', nome: 'Despesa Variável', tipo: 'CONTA_VARIAVEL', movimento: 'SAIDA', cor: '#14b8a6', userId: null },
  investimento: { id: 'cat-inv', nome: 'Investimento', tipo: 'INVESTIMENTO', movimento: 'SAIDA', cor: '#0891b2', userId: null },
  rendaFixa: { id: 'cat-renda-fixa', nome: 'Renda Fixa', tipo: 'RENDA_FIXA', movimento: 'ENTRADA', cor: '#10b981', userId: null },
  rendaVariavel: { id: 'cat-renda-var', nome: 'Renda Variável', tipo: 'RENDA_VARIAVEL', movimento: 'ENTRADA', cor: '#06b6d4', userId: null },
  investimentos: { id: 'cat-invs', nome: 'Investimentos', tipo: 'INVESTIMENTO', movimento: 'ENTRADA', cor: '#eab308', userId: null },
  outros: { id: 'cat-outros', nome: 'Outros', tipo: 'OUTROS', movimento: 'ENTRADA', cor: '#94a3b8', userId: null },
} satisfies Record<string, Categoria>

/** `buscarPorId` responde a partir de `categorias` (por padrão, as de `CATEGORIAS`). */
export function criarCategoriaRepositoryFake(categorias: Categoria[] = Object.values(CATEGORIAS)) {
  return {
    listar: vi.fn(),
    buscarPorId: vi.fn(async (_userId: string, id: string) => categorias.find((categoria) => categoria.id === id) ?? null),
  } satisfies CategoriaRepository
}

export function criarDashboardRepositoryFake() {
  return { resumo: vi.fn() } satisfies DashboardRepository
}

export function criarAuthServiceFake() {
  return {
    registrar: vi.fn(),
    login: vi.fn(),
    renovar: vi.fn(),
    obterUsuarioPorToken: vi.fn(),
  } satisfies AuthService
}

export function criarPerfilRepositoryFake() {
  return { buscar: vi.fn(), atualizar: vi.fn() } satisfies PerfilRepository
}

export function criarNavegacaoRepositoryFake() {
  return { primeiraDataComDados: vi.fn() } satisfies NavegacaoRepository
}

export function criarSprintRepositoryFake() {
  return {
    garantir: vi.fn(),
    buscarPorId: vi.fn(),
    marcarRotinaGerada: vi.fn(),
    listarPendentesDeFechamento: vi.fn(),
    fechar: vi.fn(),
    marcarFechamentoAplicado: vi.fn(),
    definirRecompensa: vi.fn(),
    listarFechados: vi.fn(),
  } satisfies SprintRepository
}

export function criarRecompensaPadraoRepositoryFake() {
  return { obter: vi.fn(), definir: vi.fn() } satisfies RecompensaPadraoRepository
}

export function criarOcorrenciaRotinaRepositoryFake() {
  return {
    listarDoSprint: vi.fn(),
    buscarPorId: vi.fn(),
    concluir: vi.fn(),
    inserirVarias: vi.fn(),
  } satisfies OcorrenciaRotinaRepository
}
