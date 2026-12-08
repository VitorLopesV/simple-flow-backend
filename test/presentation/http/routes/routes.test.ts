import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import type { Request, Response } from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createApp } from '../../../../src/app'
import { NotFoundError, SerieAlteradaError, UnauthorizedError } from '../../../../src/domain/errors/DomainError'

/**
 * Sobe a aplicação real (createApp → routes → routers → authMiddleware/validate/asyncHandler
 * → errorHandler) numa porta efêmera, trocando só as bordas: env, validação do token no
 * Supabase Auth e os controllers — cada ação do controller responde com o próprio nome
 * e com o que recebeu, para o teste saber qual handler a rota alcançou.
 */
const m = vi.hoisted(() => {
  const controller = (nome: string, acoes: string[]) =>
    Object.fromEntries(
      acoes.map((acao) => [
        acao,
        vi.fn(async (req: Request, res: Response) => {
          res.json({ acao: `${nome}.${acao}`, body: req.body, query: req.query, params: req.params })
        }),
      ]),
    )

  return {
    obterUsuarioPorToken: vi.fn(),
    supabaseClientForRequest: vi.fn(() => ({ cliente: 'supabase-da-requisicao' })),
    primeiraDataComDados: vi.fn(),
    auth: controller('auth', ['registrar', 'login', 'refresh', 'me', 'atualizarPerfil']),
    areas: controller('areas', ['listar', 'criar', 'atualizar', 'remover']),
    tarefas: controller('tarefas', ['listar', 'criar', 'atualizar', 'mover', 'arquivar', 'desarquivar', 'remover', 'concluir', 'desmarcarConclusao']),
    superTasks: controller('superTasks', ['listar', 'obter', 'criar', 'converter', 'atualizar', 'mover', 'concluir', 'desmarcarConclusao', 'arquivar', 'desarquivar', 'remover', 'adicionarFilha', 'retirarFilha']),
    rotinas: controller('rotinas', ['listar', 'criar', 'atualizar', 'remover']),
    sprints: controller('sprints', ['atual', 'proximo', 'placarAtual', 'placarProximo', 'adicionarTarefa', 'moverTarefa', 'removerTarefa', 'concluirOcorrencia', 'recompensaAtual', 'recompensaProximo', 'obterRecompensaPadrao', 'definirRecompensaPadrao', 'historico']),
    categorias: controller('categorias', ['listar']),
    entradas: controller('entradas', ['listar', 'resumo', 'criar', 'atualizar', 'remover']),
    saidas: controller('saidas', ['listar', 'resumo', 'criar', 'atualizar', 'remover']),
    cartoes: controller('cartoes', [
      'listar',
      'listarComFaturas',
      'criar',
      'atualizar',
      'remover',
      'pagarFatura',
      'criarTransacao',
      'atualizarTransacao',
      'removerTransacao',
      'atualizarTransacoesEmLote',
      'removerTransacoesEmLote',
    ]),
    dashboard: controller('dashboard', ['resumo']),
    home: controller('home', ['resumo']),
    alertas: controller('alertas', ['listar']),
    navegacao: controller('navegacao', ['limites']),
    keepalive: controller('keepalive', ['verificar']),
  }
})

vi.mock('../../../../src/infrastructure/config/env', () => ({ env: { corsOrigins: ['http://localhost:5173'], cronSecret: 'segredo-do-cron' } }))
vi.mock('../../../../src/infrastructure/auth/SupabaseAuthService', () => ({
  SupabaseAuthService: { obterUsuarioPorToken: m.obterUsuarioPorToken },
}))
vi.mock('../../../../src/infrastructure/supabase/supabaseClientForRequest', () => ({
  supabaseClientForRequest: m.supabaseClientForRequest,
}))
vi.mock('../../../../src/presentation/http/controllers/authController', () => ({ authController: m.auth }))
vi.mock('../../../../src/presentation/http/controllers/areasController', () => ({ areasController: m.areas }))
vi.mock('../../../../src/presentation/http/controllers/tarefasController', () => ({ tarefasController: m.tarefas }))
vi.mock('../../../../src/presentation/http/controllers/superTasksController', () => ({ superTasksController: m.superTasks }))
vi.mock('../../../../src/presentation/http/controllers/rotinasController', () => ({ rotinasController: m.rotinas }))
vi.mock('../../../../src/presentation/http/controllers/sprintsController', () => ({ sprintsController: m.sprints }))
vi.mock('../../../../src/presentation/http/controllers/categoriasController', () => ({ categoriasController: m.categorias }))
vi.mock('../../../../src/presentation/http/controllers/entradasController', () => ({ entradasController: m.entradas }))
vi.mock('../../../../src/presentation/http/controllers/saidasController', () => ({ saidasController: m.saidas }))
vi.mock('../../../../src/presentation/http/controllers/cartoesController', () => ({ cartoesController: m.cartoes }))
vi.mock('../../../../src/presentation/http/controllers/dashboardController', () => ({ dashboardController: m.dashboard }))
vi.mock('../../../../src/presentation/http/controllers/homeController', () => ({ homeController: m.home }))
vi.mock('../../../../src/presentation/http/controllers/alertasController', () => ({ alertasController: m.alertas }))
vi.mock('../../../../src/presentation/http/controllers/navegacaoController', () => ({ navegacaoController: m.navegacao }))
vi.mock('../../../../src/presentation/http/controllers/keepaliveController', () => ({ keepaliveController: m.keepalive }))
// O limite de competência roda de verdade (middleware + use-cases); só a consulta ao banco é trocada.
vi.mock('../../../../src/infrastructure/supabase/repositories/SupabaseNavegacaoRepository', () => ({
  SupabaseNavegacaoRepository: vi.fn(function () {
    return { primeiraDataComDados: m.primeiraDataComDados }
  }),
}))

const UUID = '123e4567-e89b-12d3-a456-426614174000'
/** Primeiro registro do usuário nos testes: limites de navegação de 2026-01 até o mês atual + 1. */
const PRIMEIRA_DATA = '2026-01-15'
const FORA_DO_LIMITE = 'Competência fora do intervalo permitido'
const UUID_2 = '223e4567-e89b-12d3-a456-426614174000'
const USUARIO = { id: 'user-1', email: 'ana@exemplo.com', nome: 'Ana' }

const ENTRADA = { descricao: 'Salário', valor: 5000, data: '2026-08-05', categoriaId: UUID, tipo: 'SALARIO', recorrente: false }
const SAIDA = {
  descricao: 'Aluguel',
  valor: 1500,
  data: '2026-08-05',
  categoriaId: UUID,
  tipo: 'CONTA',
  status: 'PENDENTE',
  formaPagamento: 'PIX',
  recorrente: false,
}
const CARTAO = {
  nome: 'Nubank',
  bandeira: 'MASTERCARD',
  ultimosDigitos: '1234',
  limite: 5000,
  diaFechamento: 10,
  diaVencimento: 20,
  cor: '#820ad1',
  ativo: true,
}
const PERFIL = {
  nome: 'Ana Souza',
  email: 'ana@exemplo.com',
  telefone: '11999998888',
  fotoUrl: 'data:image/jpeg;base64,/9j/4AAQ',
}
const AREA = { nome: 'Estudos', cor: '#10b981' }
const TAREFA = { titulo: 'Pintar a casa', areaId: UUID }
const ROTINA = {
  nome: 'Remédio',
  repeticao: { modo: 'DIAS_DA_SEMANA', dias: [1, 3] },
  vezes: [{ hora: '08:00' }, { hora: null }],
}
const LOTE_EDICAO = { ids: [UUID_2], tipo: 'LAZER' }
const LOTE_REMOCAO = { ids: [UUID_2] }
const TRANSACAO = {
  descricao: 'Mercado',
  valor: 200,
  data: '2026-08-15',
  categoriaId: UUID,
  tipo: 'ALIMENTACAO',
  recorrente: false,
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface Rota {
  metodo: Metodo
  caminho: string
  acao: string
  body?: unknown
}

const ROTAS_PUBLICAS: Rota[] = [
  { metodo: 'POST', caminho: '/api/auth/registro', acao: 'auth.registrar', body: { email: 'ana@exemplo.com', senha: 'segredo', nome: 'Ana' } },
  { metodo: 'POST', caminho: '/api/auth/login', acao: 'auth.login', body: { email: 'ana@exemplo.com', senha: 'segredo' } },
  { metodo: 'POST', caminho: '/api/auth/refresh', acao: 'auth.refresh', body: { refreshToken: 'refresh' } },
]

const ROTAS_PROTEGIDAS: Rota[] = [
  { metodo: 'GET', caminho: '/api/auth/me', acao: 'auth.me' },
  { metodo: 'PATCH', caminho: '/api/auth/me', acao: 'auth.atualizarPerfil', body: PERFIL },
  { metodo: 'GET', caminho: '/api/areas', acao: 'areas.listar' },
  { metodo: 'POST', caminho: '/api/areas', acao: 'areas.criar', body: AREA },
  { metodo: 'PUT', caminho: `/api/areas/${UUID}`, acao: 'areas.atualizar', body: AREA },
  { metodo: 'DELETE', caminho: `/api/areas/${UUID}`, acao: 'areas.remover' },
  { metodo: 'DELETE', caminho: `/api/areas/${UUID}?tarefas=excluir`, acao: 'areas.remover' },
  { metodo: 'DELETE', caminho: `/api/areas/${UUID}?tarefas=mover&destinoId=${UUID_2}`, acao: 'areas.remover' },
  { metodo: 'GET', caminho: '/api/tarefas', acao: 'tarefas.listar' },
  { metodo: 'GET', caminho: `/api/tarefas?areaId=${UUID}&arquivadas=true`, acao: 'tarefas.listar' },
  { metodo: 'POST', caminho: '/api/tarefas', acao: 'tarefas.criar', body: TAREFA },
  { metodo: 'PUT', caminho: `/api/tarefas/${UUID}`, acao: 'tarefas.atualizar', body: { titulo: 'Pintar a casa' } },
  { metodo: 'PATCH', caminho: `/api/tarefas/${UUID}/area`, acao: 'tarefas.mover', body: { areaId: UUID_2 } },
  { metodo: 'PATCH', caminho: `/api/tarefas/${UUID}/concluir`, acao: 'tarefas.concluir' },
  { metodo: 'DELETE', caminho: `/api/tarefas/${UUID}/conclusao`, acao: 'tarefas.desmarcarConclusao' },
  { metodo: 'PATCH', caminho: `/api/sprints/ocorrencias/${UUID}/concluir`, acao: 'sprints.concluirOcorrencia' },
  { metodo: 'PATCH', caminho: `/api/tarefas/${UUID}/arquivar`, acao: 'tarefas.arquivar' },
  { metodo: 'PATCH', caminho: `/api/tarefas/${UUID}/desarquivar`, acao: 'tarefas.desarquivar' },
  { metodo: 'DELETE', caminho: `/api/tarefas/${UUID}`, acao: 'tarefas.remover' },
  { metodo: 'GET', caminho: '/api/super-tasks', acao: 'superTasks.listar' },
  { metodo: 'GET', caminho: `/api/super-tasks?areaId=${UUID}&arquivadas=true`, acao: 'superTasks.listar' },
  { metodo: 'GET', caminho: `/api/super-tasks/${UUID}`, acao: 'superTasks.obter' },
  { metodo: 'POST', caminho: '/api/super-tasks', acao: 'superTasks.criar', body: { titulo: 'TCC', areaId: UUID } },
  { metodo: 'POST', caminho: '/api/super-tasks/converter', acao: 'superTasks.converter', body: { tarefaId: UUID, dataTermino: '2026-12-20' } },
  { metodo: 'PUT', caminho: `/api/super-tasks/${UUID}`, acao: 'superTasks.atualizar', body: { titulo: 'TCC' } },
  { metodo: 'PATCH', caminho: `/api/super-tasks/${UUID}/area`, acao: 'superTasks.mover', body: { areaId: UUID_2 } },
  { metodo: 'PATCH', caminho: `/api/super-tasks/${UUID}/concluir`, acao: 'superTasks.concluir' },
  { metodo: 'DELETE', caminho: `/api/super-tasks/${UUID}/conclusao`, acao: 'superTasks.desmarcarConclusao' },
  { metodo: 'PATCH', caminho: `/api/super-tasks/${UUID}/arquivar`, acao: 'superTasks.arquivar' },
  { metodo: 'PATCH', caminho: `/api/super-tasks/${UUID}/desarquivar`, acao: 'superTasks.desarquivar' },
  { metodo: 'DELETE', caminho: `/api/super-tasks/${UUID}`, acao: 'superTasks.remover' },
  { metodo: 'DELETE', caminho: `/api/super-tasks/${UUID}?filhas=excluir`, acao: 'superTasks.remover' },
  { metodo: 'POST', caminho: `/api/super-tasks/${UUID}/tarefas`, acao: 'superTasks.adicionarFilha', body: { tarefaId: UUID_2 } },
  { metodo: 'DELETE', caminho: `/api/super-tasks/${UUID}/tarefas/${UUID_2}`, acao: 'superTasks.retirarFilha' },
  { metodo: 'GET', caminho: '/api/rotinas', acao: 'rotinas.listar' },
  { metodo: 'POST', caminho: '/api/rotinas', acao: 'rotinas.criar', body: ROTINA },
  { metodo: 'PUT', caminho: `/api/rotinas/${UUID}`, acao: 'rotinas.atualizar', body: ROTINA },
  { metodo: 'DELETE', caminho: `/api/rotinas/${UUID}`, acao: 'rotinas.remover' },
  { metodo: 'GET', caminho: '/api/sprints/atual', acao: 'sprints.atual' },
  { metodo: 'GET', caminho: '/api/sprints/proximo', acao: 'sprints.proximo' },
  { metodo: 'GET', caminho: '/api/sprints/atual/placar', acao: 'sprints.placarAtual' },
  { metodo: 'GET', caminho: '/api/sprints/proximo/placar', acao: 'sprints.placarProximo' },
  { metodo: 'PUT', caminho: '/api/sprints/atual/recompensa', acao: 'sprints.recompensaAtual', body: { recompensa: 'Pizza' } },
  { metodo: 'PUT', caminho: '/api/sprints/proximo/recompensa', acao: 'sprints.recompensaProximo', body: { recompensa: null } },
  { metodo: 'GET', caminho: '/api/sprints/recompensa-padrao', acao: 'sprints.obterRecompensaPadrao' },
  { metodo: 'PUT', caminho: '/api/sprints/recompensa-padrao', acao: 'sprints.definirRecompensaPadrao', body: { recompensaPadrao: 'Cinema' } },
  { metodo: 'GET', caminho: '/api/sprints/historico', acao: 'sprints.historico' },
  { metodo: 'GET', caminho: '/api/sprints/historico?page=2&pageSize=50', acao: 'sprints.historico' },
  { metodo: 'POST', caminho: '/api/sprints/tarefas', acao: 'sprints.adicionarTarefa', body: { tarefaId: UUID } },
  { metodo: 'POST', caminho: '/api/sprints/tarefas', acao: 'sprints.adicionarTarefa', body: { tarefaId: UUID, dia: '2026-11-18' } },
  { metodo: 'PATCH', caminho: `/api/sprints/tarefas/${UUID}/dia`, acao: 'sprints.moverTarefa', body: { dia: '2026-11-19' } },
  { metodo: 'DELETE', caminho: `/api/sprints/tarefas/${UUID}`, acao: 'sprints.removerTarefa' },
  { metodo: 'GET', caminho: '/api/categorias', acao: 'categorias.listar' },
  { metodo: 'GET', caminho: '/api/entradas/resumo?competencia=2026-08', acao: 'entradas.resumo' },
  { metodo: 'GET', caminho: '/api/entradas?mes=8&ano=2026', acao: 'entradas.listar' },
  { metodo: 'POST', caminho: '/api/entradas', acao: 'entradas.criar', body: ENTRADA },
  { metodo: 'PUT', caminho: `/api/entradas/${UUID}`, acao: 'entradas.atualizar', body: ENTRADA },
  { metodo: 'DELETE', caminho: `/api/entradas/${UUID}`, acao: 'entradas.remover' },
  { metodo: 'DELETE', caminho: `/api/entradas/${UUID}?confirmar=true`, acao: 'entradas.remover' },
  { metodo: 'PUT', caminho: `/api/entradas/${UUID}?confirmar=true`, acao: 'entradas.atualizar', body: ENTRADA },
  { metodo: 'GET', caminho: '/api/saidas/resumo?competencia=2026-08', acao: 'saidas.resumo' },
  { metodo: 'GET', caminho: '/api/saidas?mes=8&ano=2026', acao: 'saidas.listar' },
  { metodo: 'POST', caminho: '/api/saidas', acao: 'saidas.criar', body: SAIDA },
  { metodo: 'PUT', caminho: `/api/saidas/${UUID}`, acao: 'saidas.atualizar', body: SAIDA },
  { metodo: 'DELETE', caminho: `/api/saidas/${UUID}`, acao: 'saidas.remover' },
  { metodo: 'DELETE', caminho: `/api/saidas/${UUID}?confirmar=true`, acao: 'saidas.remover' },
  { metodo: 'PUT', caminho: `/api/saidas/${UUID}?confirmar=true`, acao: 'saidas.atualizar', body: SAIDA },
  { metodo: 'GET', caminho: '/api/cartoes/faturas?competencia=2026-08', acao: 'cartoes.listarComFaturas' },
  { metodo: 'POST', caminho: `/api/cartoes/${UUID}/transacoes`, acao: 'cartoes.criarTransacao', body: TRANSACAO },
  { metodo: 'PUT', caminho: `/api/cartoes/${UUID}/transacoes/${UUID_2}`, acao: 'cartoes.atualizarTransacao', body: TRANSACAO },
  { metodo: 'DELETE', caminho: `/api/cartoes/${UUID}/transacoes/${UUID_2}`, acao: 'cartoes.removerTransacao' },
  { metodo: 'DELETE', caminho: `/api/cartoes/${UUID}/transacoes/${UUID_2}?confirmar=true`, acao: 'cartoes.removerTransacao' },
  { metodo: 'PATCH', caminho: `/api/cartoes/${UUID}/transacoes/lote`, acao: 'cartoes.atualizarTransacoesEmLote', body: LOTE_EDICAO },
  { metodo: 'PATCH', caminho: `/api/cartoes/${UUID}/transacoes/lote?confirmar=true`, acao: 'cartoes.atualizarTransacoesEmLote', body: LOTE_EDICAO },
  { metodo: 'POST', caminho: `/api/cartoes/${UUID}/transacoes/lote/remover`, acao: 'cartoes.removerTransacoesEmLote', body: LOTE_REMOCAO },
  { metodo: 'POST', caminho: `/api/cartoes/${UUID}/transacoes/lote/remover?confirmar=true`, acao: 'cartoes.removerTransacoesEmLote', body: LOTE_REMOCAO },
  { metodo: 'GET', caminho: '/api/cartoes', acao: 'cartoes.listar' },
  { metodo: 'POST', caminho: '/api/cartoes', acao: 'cartoes.criar', body: CARTAO },
  { metodo: 'PUT', caminho: `/api/cartoes/${UUID}`, acao: 'cartoes.atualizar', body: CARTAO },
  { metodo: 'DELETE', caminho: `/api/cartoes/${UUID}`, acao: 'cartoes.remover' },
  { metodo: 'PATCH', caminho: `/api/faturas/${UUID}/pagar`, acao: 'cartoes.pagarFatura' },
  { metodo: 'GET', caminho: '/api/dashboard/resumo?competencia=2026-08', acao: 'dashboard.resumo' },
  { metodo: 'GET', caminho: '/api/dashboard/resumo?competencia=2026-01', acao: 'dashboard.resumo' },
  { metodo: 'GET', caminho: '/api/home/resumo', acao: 'home.resumo' },
  { metodo: 'GET', caminho: '/api/alertas', acao: 'alertas.listar' },
  { metodo: 'GET', caminho: '/api/navegacao/limites', acao: 'navegacao.limites' },
]

/** Entrada inválida por rota validada, com a mensagem que o schema devolve (quando é uma mensagem própria). */
const ENTRADAS_INVALIDAS: (Omit<Rota, 'acao'> & { mensagem?: string })[] = [
  { metodo: 'POST', caminho: '/api/areas', body: { ...AREA, nome: '' }, mensagem: 'Informe o nome da área.' },
  { metodo: 'POST', caminho: '/api/areas', body: { ...AREA, cor: 'verde' }, mensagem: 'Cor inválida, use o formato #RRGGBB.' },
  { metodo: 'PUT', caminho: '/api/areas/abc', body: AREA, mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: `/api/areas/${UUID}?tarefas=apagar`, mensagem: 'Escolha mover ou excluir as tarefas.' },
  { metodo: 'DELETE', caminho: `/api/areas/${UUID}?tarefas=mover`, mensagem: 'Informe a área de destino das tarefas.' },
  { metodo: 'DELETE', caminho: `/api/areas/${UUID}?destinoId=${UUID_2}`, mensagem: 'A área de destino só vale ao mover as tarefas.' },
  { metodo: 'POST', caminho: '/api/tarefas', body: { areaId: UUID }, mensagem: 'Informe o título da tarefa.' },
  { metodo: 'POST', caminho: '/api/tarefas', body: { titulo: 'x' }, mensagem: 'Área inválida.' },
  { metodo: 'POST', caminho: '/api/tarefas', body: { ...TAREFA, tempoEstimado: 45 }, mensagem: 'Tempo estimado inválido: use 15, 30, 60, 120 ou 240 minutos.' },
  { metodo: 'PUT', caminho: '/api/tarefas/abc', body: { titulo: 'x' }, mensagem: 'Identificador inválido.' },
  { metodo: 'PATCH', caminho: `/api/tarefas/${UUID}/area`, body: { areaId: 'x' }, mensagem: 'Área de destino inválida.' },
  { metodo: 'PATCH', caminho: '/api/tarefas/abc/arquivar', mensagem: 'Identificador inválido.' },
  { metodo: 'PATCH', caminho: '/api/tarefas/abc/desarquivar', mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: '/api/tarefas/abc', mensagem: 'Identificador inválido.' },
  { metodo: 'PUT', caminho: '/api/sprints/proximo/recompensa', body: {}, mensagem: 'Recompensa inválida: use um texto de até 120 caracteres.' },
  { metodo: 'PUT', caminho: '/api/sprints/proximo/recompensa', body: { recompensa: 'x'.repeat(121) }, mensagem: 'Recompensa inválida: use um texto de até 120 caracteres.' },
  { metodo: 'PUT', caminho: '/api/sprints/recompensa-padrao', body: { recompensaPadrao: 5 }, mensagem: 'Recompensa inválida: use um texto de até 120 caracteres.' },
  { metodo: 'GET', caminho: '/api/sprints/historico?pageSize=51', mensagem: 'Tamanho de página inválido: no máximo 50.' },
  { metodo: 'GET', caminho: '/api/sprints/historico?pageSize=0', mensagem: 'Tamanho de página inválido.' },
  { metodo: 'GET', caminho: '/api/sprints/historico?page=0', mensagem: 'Página inválida.' },
  { metodo: 'POST', caminho: '/api/sprints/tarefas', body: {}, mensagem: 'Tarefa inválida.' },
  { metodo: 'POST', caminho: '/api/sprints/tarefas', body: { tarefaId: UUID, dia: '18/11' }, mensagem: 'Dia inválido, use o formato YYYY-MM-DD.' },
  { metodo: 'PATCH', caminho: `/api/sprints/tarefas/${UUID}/dia`, body: {}, mensagem: 'Dia inválido, use o formato YYYY-MM-DD.' },
  { metodo: 'PATCH', caminho: '/api/sprints/tarefas/abc/dia', body: { dia: '2026-11-19' }, mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: '/api/sprints/tarefas/abc', mensagem: 'Identificador inválido.' },
  { metodo: 'PATCH', caminho: '/api/tarefas/abc/concluir', mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: '/api/tarefas/abc/conclusao', mensagem: 'Identificador inválido.' },
  { metodo: 'POST', caminho: '/api/super-tasks', body: { areaId: UUID }, mensagem: 'Informe o título da Super task.' },
  { metodo: 'POST', caminho: '/api/super-tasks', body: { titulo: 'x' }, mensagem: 'Área inválida.' },
  { metodo: 'POST', caminho: '/api/super-tasks', body: { titulo: 'x', areaId: UUID, dataTermino: '20/12' }, mensagem: 'Data de término inválida, use o formato YYYY-MM-DD.' },
  { metodo: 'POST', caminho: '/api/super-tasks/converter', body: {}, mensagem: 'Tarefa inválida.' },
  { metodo: 'GET', caminho: '/api/super-tasks/abc', mensagem: 'Identificador inválido.' },
  { metodo: 'PUT', caminho: '/api/super-tasks/abc', body: { titulo: 'x' }, mensagem: 'Identificador inválido.' },
  { metodo: 'PATCH', caminho: `/api/super-tasks/${UUID}/area`, body: { areaId: 'x' }, mensagem: 'Área de destino inválida.' },
  { metodo: 'PATCH', caminho: '/api/super-tasks/abc/concluir', mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: '/api/super-tasks/abc/conclusao', mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: `/api/super-tasks/${UUID}?filhas=talvez`, mensagem: 'Destino das filhas inválido, use soltar ou excluir.' },
  { metodo: 'POST', caminho: `/api/super-tasks/${UUID}/tarefas`, body: {}, mensagem: 'Tarefa inválida.' },
  { metodo: 'DELETE', caminho: `/api/super-tasks/${UUID}/tarefas/abc`, mensagem: 'Tarefa inválida.' },
  { metodo: 'GET', caminho: '/api/super-tasks?arquivadas=talvez', mensagem: 'Filtro de arquivadas inválido, use true ou false.' },
  { metodo: 'PATCH', caminho: '/api/sprints/ocorrencias/abc/concluir', mensagem: 'Identificador inválido.' },
  { metodo: 'POST', caminho: '/api/rotinas', body: { ...ROTINA, nome: ' ' }, mensagem: 'Informe o nome do item.' },
  { metodo: 'POST', caminho: '/api/rotinas', body: { ...ROTINA, repeticao: { modo: 'DIAS_DA_SEMANA', dias: [] } }, mensagem: 'Marque pelo menos um dia da semana.' },
  { metodo: 'POST', caminho: '/api/rotinas', body: { ...ROTINA, repeticao: { modo: 'A_CADA_N_DIAS', intervalo: 0, dataInicial: '2026-11-16' } }, mensagem: 'Informe o intervalo em dias (mínimo 1).' },
  { metodo: 'POST', caminho: '/api/rotinas', body: { ...ROTINA, vezes: [] }, mensagem: 'Informe pelo menos uma vez no dia.' },
  { metodo: 'PUT', caminho: '/api/rotinas/abc', body: ROTINA, mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: '/api/rotinas/abc', mensagem: 'Identificador inválido.' },
  { metodo: 'GET', caminho: '/api/tarefas?arquivadas=talvez', mensagem: 'Filtro de arquivadas inválido, use true ou false.' },
  { metodo: 'POST', caminho: '/api/auth/registro', body: { email: 'ana', senha: 'segredo' }, mensagem: 'E-mail inválido.' },
  { metodo: 'POST', caminho: '/api/auth/login', body: { email: 'ana@exemplo.com', senha: '' }, mensagem: 'Informe a senha.' },
  { metodo: 'POST', caminho: '/api/auth/refresh', body: { refreshToken: '' }, mensagem: 'Informe o refresh token.' },
  { metodo: 'POST', caminho: '/api/auth/registro', body: { email: 'ana@exemplo.com', senha: 'segredo', telefone: '123' }, mensagem: 'Telefone inválido, informe só os números com DDD (10 ou 11 dígitos).' },
  { metodo: 'PATCH', caminho: '/api/auth/me', body: { ...PERFIL, nome: 'A' }, mensagem: 'O nome deve ter entre 2 e 60 caracteres.' },
  { metodo: 'PATCH', caminho: '/api/auth/me', body: { ...PERFIL, email: 'ana' }, mensagem: 'E-mail inválido.' },
  { metodo: 'PATCH', caminho: '/api/auth/me', body: { ...PERFIL, telefone: '(11) 99999-8888' }, mensagem: 'Telefone inválido, informe só os números com DDD (10 ou 11 dígitos).' },
  { metodo: 'PATCH', caminho: '/api/auth/me', body: { ...PERFIL, fotoUrl: 'https://exemplo.com/foto.jpg' }, mensagem: 'Foto inválida, envie uma imagem JPEG, PNG ou WebP.' },
  { metodo: 'GET', caminho: '/api/entradas/resumo?competencia=08-2026', mensagem: 'Competência inválida, use o formato YYYY-MM.' },
  { metodo: 'GET', caminho: '/api/entradas?mes=13&ano=2026' },
  { metodo: 'POST', caminho: '/api/entradas', body: { ...ENTRADA, valor: -1 }, mensagem: 'O valor deve ser positivo.' },
  { metodo: 'POST', caminho: '/api/entradas', body: { ...ENTRADA, tipo: 'CONTA' }, mensagem: 'Tipo de entrada inválido, use Salário, Freelance, Rendimentos, Reembolso ou Outros.' },
  { metodo: 'GET', caminho: '/api/entradas?mes=8&ano=2026&tipo=CONTA', mensagem: 'Tipo de entrada inválido, use Salário, Freelance, Rendimentos, Reembolso ou Outros.' },
  { metodo: 'PUT', caminho: '/api/entradas/abc', body: ENTRADA, mensagem: 'Identificador inválido.' },
  { metodo: 'PUT', caminho: `/api/entradas/${UUID}`, body: { ...ENTRADA, data: '05/08/2026' }, mensagem: 'Data inválida, use o formato YYYY-MM-DD.' },
  { metodo: 'DELETE', caminho: `/api/entradas/${UUID}_2026-08`, mensagem: 'Identificador inválido.' },
  { metodo: 'DELETE', caminho: `/api/entradas/${UUID}?confirmar=sim`, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'PUT', caminho: `/api/entradas/${UUID}?confirmar=1`, body: ENTRADA, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'GET', caminho: '/api/saidas/resumo', },
  { metodo: 'DELETE', caminho: `/api/saidas/${UUID}?confirmar=sim`, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'PUT', caminho: `/api/saidas/${UUID}?confirmar=x`, body: SAIDA, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'DELETE', caminho: `/api/cartoes/${UUID}/transacoes/${UUID_2}?confirmar=sim`, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'PUT', caminho: `/api/cartoes/${UUID}/transacoes/${UUID_2}?confirmar=sim`, body: TRANSACAO, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'GET', caminho: '/api/saidas?mes=8&ano=2026&status=ATRASADO' },
  {
    metodo: 'POST',
    caminho: '/api/saidas',
    body: { ...SAIDA, formaPagamento: 'CARTAO_CREDITO' },
    mensagem: 'Gastos no cartão de crédito devem ser lançados na aba Cartões.',
  },
  { metodo: 'PUT', caminho: '/api/saidas/abc', body: SAIDA, mensagem: 'Identificador inválido.' },
  { metodo: 'PUT', caminho: `/api/saidas/${UUID}`, body: { ...SAIDA, categoriaId: 'x' }, mensagem: 'Categoria inválida.' },
  { metodo: 'DELETE', caminho: '/api/saidas/abc', mensagem: 'Identificador inválido.' },
  { metodo: 'GET', caminho: '/api/cartoes/faturas?competencia=2026-8', mensagem: 'Competência inválida, use o formato YYYY-MM.' },
  { metodo: 'POST', caminho: '/api/cartoes/abc/transacoes', body: TRANSACAO, mensagem: 'Cartão inválido.' },
  { metodo: 'POST', caminho: `/api/cartoes/${UUID}/transacoes`, body: { ...TRANSACAO, valor: 0 }, mensagem: 'O valor deve ser positivo.' },
  { metodo: 'PUT', caminho: `/api/cartoes/${UUID}/transacoes/abc`, body: TRANSACAO, mensagem: 'Identificador inválido.' },
  { metodo: 'PUT', caminho: `/api/cartoes/${UUID}/transacoes/${UUID_2}`, body: { ...TRANSACAO, descricao: '' }, mensagem: 'Informe a descrição.' },
  { metodo: 'DELETE', caminho: `/api/cartoes/abc/transacoes/${UUID_2}`, mensagem: 'Cartão inválido.' },
  { metodo: 'PATCH', caminho: `/api/cartoes/abc/transacoes/lote`, body: LOTE_EDICAO, mensagem: 'Cartão inválido.' },
  { metodo: 'PATCH', caminho: `/api/cartoes/${UUID}/transacoes/lote`, body: { ids: [UUID_2] }, mensagem: 'Informe a categoria e/ou o tipo a alterar.' },
  { metodo: 'PATCH', caminho: `/api/cartoes/${UUID}/transacoes/lote`, body: { ids: [], tipo: 'LAZER' }, mensagem: 'Informe ao menos uma transação.' },
  { metodo: 'PATCH', caminho: `/api/cartoes/${UUID}/transacoes/lote`, body: { ids: [UUID_2, UUID_2], tipo: 'LAZER' }, mensagem: 'Não repita transações na lista.' },
  { metodo: 'PATCH', caminho: `/api/cartoes/${UUID}/transacoes/lote?confirmar=sim`, body: LOTE_EDICAO, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'POST', caminho: `/api/cartoes/abc/transacoes/lote/remover`, body: LOTE_REMOCAO, mensagem: 'Cartão inválido.' },
  { metodo: 'POST', caminho: `/api/cartoes/${UUID}/transacoes/lote/remover`, body: { ids: ['abc'] }, mensagem: 'Identificador inválido.' },
  { metodo: 'POST', caminho: `/api/cartoes/${UUID}/transacoes/lote/remover?confirmar=sim`, body: LOTE_REMOCAO, mensagem: 'Confirmação inválida, use true ou false.' },
  { metodo: 'POST', caminho: '/api/cartoes', body: { ...CARTAO, ultimosDigitos: '12' }, mensagem: 'Informe os 4 últimos dígitos.' },
  { metodo: 'PUT', caminho: '/api/cartoes/abc', body: CARTAO, mensagem: 'Identificador inválido.' },
  { metodo: 'PUT', caminho: `/api/cartoes/${UUID}`, body: { ...CARTAO, limite: -1 }, mensagem: 'O limite não pode ser negativo.' },
  { metodo: 'DELETE', caminho: '/api/cartoes/abc', mensagem: 'Identificador inválido.' },
  { metodo: 'PATCH', caminho: '/api/faturas/abc/pagar', mensagem: 'Identificador inválido.' },
  { metodo: 'GET', caminho: '/api/dashboard/resumo?competencia=agosto', mensagem: 'Competência inválida, use o formato YYYY-MM.' },
  // Fora dos limites de navegação (antes do primeiro mês com dados ou depois do mês atual + 1).
  { metodo: 'GET', caminho: '/api/saidas?mes=12&ano=2025', mensagem: FORA_DO_LIMITE },
  { metodo: 'GET', caminho: '/api/saidas?mes=1&ano=2099', mensagem: FORA_DO_LIMITE },
  { metodo: 'GET', caminho: '/api/saidas/resumo?competencia=2025-12', mensagem: FORA_DO_LIMITE },
  { metodo: 'GET', caminho: '/api/entradas?mes=12&ano=2025', mensagem: FORA_DO_LIMITE },
  { metodo: 'GET', caminho: '/api/entradas/resumo?competencia=2099-01', mensagem: FORA_DO_LIMITE },
  { metodo: 'GET', caminho: '/api/cartoes/faturas?competencia=2025-12', mensagem: FORA_DO_LIMITE },
  { metodo: 'GET', caminho: '/api/dashboard/resumo?competencia=2099-01', mensagem: FORA_DO_LIMITE },
]

const todasAsAcoes = () =>
  [m.auth, m.categorias, m.entradas, m.saidas, m.cartoes, m.dashboard, m.home, m.alertas, m.navegacao, m.keepalive].flatMap(Object.values)

let servidor: Server
let baseUrl: string

async function requisitar(metodo: Metodo, caminho: string, { body, token = 'token-valido' }: { body?: unknown; token?: string | null } = {}) {
  const resposta = await fetch(`${baseUrl}${caminho}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const texto = await resposta.text()
  let corpo: unknown = texto
  try {
    corpo = JSON.parse(texto)
  } catch {
    // Respostas 404 padrão do Express são HTML.
  }
  return { status: resposta.status, corpo: corpo as Record<string, unknown> }
}

describe('rotas HTTP', () => {
  beforeAll(async () => {
    servidor = createApp().listen(0)
    await new Promise((resolve) => servidor.once('listening', resolve))
    baseUrl = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await new Promise((resolve) => servidor.close(resolve))
  })

  beforeEach(() => {
    vi.clearAllMocks()
    m.obterUsuarioPorToken.mockResolvedValue(USUARIO)
    m.primeiraDataComDados.mockResolvedValue(PRIMEIRA_DATA)
  })

  it('GET /api/health responde sem autenticação', async () => {
    const { status, corpo } = await requisitar('GET', '/api/health', { token: null })

    expect(status).toBe(200)
    expect(corpo).toEqual({ status: 'ok' })
  })

  describe('GET /api/keepalive (Vercel Cron)', () => {
    it('alcança o controller com o Bearer da CRON_SECRET, sem passar pela autenticação de usuário', async () => {
      const resposta = await fetch(`${baseUrl}/api/keepalive`, { headers: { Authorization: 'Bearer segredo-do-cron' } })

      expect(resposta.status).toBe(200)
      expect(((await resposta.json()) as { acao: string }).acao).toBe('keepalive.verificar')
      expect(m.obterUsuarioPorToken).not.toHaveBeenCalled()
    })

    it.each([[undefined], ['Bearer errado'], ['Bearer token-valido']])('responde 401 com Authorization %s e não chama o controller', async (authorization) => {
      const resposta = await fetch(`${baseUrl}/api/keepalive`, { headers: authorization ? { Authorization: authorization } : {} })

      expect(resposta.status).toBe(401)
      expect(await resposta.json()).toEqual({ message: 'Chamada não autorizada.' })
      expect(m.keepalive.verificar).not.toHaveBeenCalled()
    })
  })

  describe('rotas públicas', () => {
    it.each(ROTAS_PUBLICAS)('$metodo $caminho alcança $acao sem token', async ({ metodo, caminho, acao, body }) => {
      const { status, corpo } = await requisitar(metodo, caminho, { body, token: null })

      expect(status).toBe(200)
      expect(corpo.acao).toBe(acao)
      expect(m.obterUsuarioPorToken).not.toHaveBeenCalled()
    })
  })

  describe('rotas protegidas', () => {
    it.each(ROTAS_PROTEGIDAS)('$metodo $caminho alcança $acao com token válido', async ({ metodo, caminho, acao, body }) => {
      const { status, corpo } = await requisitar(metodo, caminho, { body })

      expect(status).toBe(200)
      expect(corpo.acao).toBe(acao)
      expect(m.obterUsuarioPorToken).toHaveBeenCalledWith('token-valido')
      expect(m.supabaseClientForRequest).toHaveBeenCalledWith('token-valido')
    })

    it.each(ROTAS_PROTEGIDAS)('$metodo $caminho responde 401 sem token e não chama o controller', async ({ metodo, caminho, body }) => {
      const { status, corpo } = await requisitar(metodo, caminho, { body, token: null })

      expect(status).toBe(401)
      expect(corpo).toEqual({ message: 'Token de acesso ausente.' })
      for (const acao of todasAsAcoes()) expect(acao).not.toHaveBeenCalled()
    })

    it('responde 401 com token rejeitado pelo Supabase Auth', async () => {
      m.obterUsuarioPorToken.mockRejectedValue(new UnauthorizedError('Token inválido ou expirado.'))

      const { status, corpo } = await requisitar('GET', '/api/categorias', { token: 'expirado' })

      expect(status).toBe(401)
      expect(corpo).toEqual({ message: 'Token inválido ou expirado.' })
      expect(m.categorias.listar).not.toHaveBeenCalled()
    })

    it('autentica antes de validar: entrada inválida sem token ainda responde 401', async () => {
      const { status } = await requisitar('POST', '/api/entradas', { body: {}, token: null })

      expect(status).toBe(401)
    })
  })

  describe('validação de schema', () => {
    it.each(ENTRADAS_INVALIDAS)('$metodo $caminho responde 422 com entrada inválida', async ({ metodo, caminho, body, mensagem }) => {
      const { status, corpo } = await requisitar(metodo, caminho, { body })

      expect(status).toBe(422)
      expect(typeof corpo.message).toBe('string')
      if (mensagem === FORA_DO_LIMITE) expect(corpo.message).toMatch(/^Competência fora do intervalo permitido \(2026-01 a \d{4}-\d{2}\)\.$/)
      else if (mensagem) expect(corpo.message).toBe(mensagem)
      for (const acao of todasAsAcoes()) expect(acao).not.toHaveBeenCalled()
    })

    it('entrega ao controller a query já convertida e com os defaults do schema', async () => {
      const { corpo } = await requisitar('GET', '/api/entradas?mes=8&ano=2026&busca=sal')

      expect(corpo.query).toEqual({ mes: 8, ano: 2026, busca: 'sal', page: 1, pageSize: 20 })
    })

    it('entrega ao controller o body já parseado, com os defaults do schema', async () => {
      const { corpo } = await requisitar('POST', `/api/cartoes/${UUID}/transacoes`, { body: { ...TRANSACAO, extra: 'x' } })

      expect(corpo.body).toEqual({ ...TRANSACAO, parcelaAtual: 1, totalParcelas: 1 })
      expect(corpo.params).toEqual({ cartaoId: UUID })
    })

    it.each(['entradas', 'saidas'])('PUT /api/%s/:id rejeita o antigo id sintético de projeção com 422', async (recurso) => {
      const { status, corpo } = await requisitar('PUT', `/api/${recurso}/${UUID}_2026-10`, {
        body: recurso === 'entradas' ? ENTRADA : SAIDA,
      })

      expect(status).toBe(422)
      expect(corpo).toEqual({ message: 'Identificador inválido.' })
      for (const acao of todasAsAcoes()) expect(acao).not.toHaveBeenCalled()
    })
  })

  describe('PATCH /api/auth/me', () => {
    const fotoCom = (bytes: number) => `data:image/jpeg;base64,${Buffer.alloc(bytes, 1).toString('base64')}`

    it('aceita foto de até 500 KB e entrega o body ao controller', async () => {
      const fotoUrl = fotoCom(500 * 1024)

      const { status, corpo } = await requisitar('PATCH', '/api/auth/me', { body: { fotoUrl } })

      expect(status).toBe(200)
      expect(corpo.body).toEqual({ fotoUrl })
    })

    it('rejeita foto acima de 500 KB com 422 e mensagem clara, sem chamar o controller', async () => {
      const { status, corpo } = await requisitar('PATCH', '/api/auth/me', { body: { fotoUrl: fotoCom(500 * 1024 + 1) } })

      expect(status).toBe(422)
      expect(corpo).toEqual({ message: 'A foto deve ter no máximo 500 KB.' })
      expect(m.auth.atualizarPerfil).not.toHaveBeenCalled()
    })

    it('rejeita corpo acima do limite do express.json com 413 e mensagem clara', async () => {
      const { status, corpo } = await requisitar('PATCH', '/api/auth/me', { body: { fotoUrl: fotoCom(1024 * 1024) } })

      expect(status).toBe(413)
      expect(corpo).toEqual({ message: 'Requisição muito grande. A foto deve ter no máximo 500 KB.' })
      expect(m.auth.atualizarPerfil).not.toHaveBeenCalled()
    })

    it('descarta um id enviado no corpo — o dono do perfil vem só do token', async () => {
      const { corpo } = await requisitar('PATCH', '/api/auth/me', { body: { id: 'outro-usuario', nome: 'Invasor' } })

      expect(corpo.body).toEqual({ nome: 'Invasor' })
      expect(m.obterUsuarioPorToken).toHaveBeenCalledWith('token-valido')
    })
  })

  describe('limites de navegação entre meses', () => {
    const competenciaRelativa = (meses: number) => {
      const [ano, mes] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' })
        .format(new Date())
        .split('-')
        .map(Number) as [number, number]
      const data = new Date(Date.UTC(ano, mes - 1 + meses, 1))
      return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`
    }

    it('aceita o mês atual + 1 e rejeita o + 2', async () => {
      const permitido = await requisitar('GET', `/api/saidas/resumo?competencia=${competenciaRelativa(1)}`)
      const proibido = await requisitar('GET', `/api/saidas/resumo?competencia=${competenciaRelativa(2)}`)

      expect(permitido.status).toBe(200)
      expect(proibido.status).toBe(422)
    })

    it('usuário sem dados: só o mês atual e o seguinte', async () => {
      m.primeiraDataComDados.mockResolvedValue(null)

      const atual = await requisitar('GET', `/api/dashboard/resumo?competencia=${competenciaRelativa(0)}`)
      const anterior = await requisitar('GET', `/api/dashboard/resumo?competencia=${competenciaRelativa(-1)}`)

      expect(atual.status).toBe(200)
      expect(anterior.status).toBe(422)
    })

    it('consulta os limites com o client da requisição, depois de autenticar', async () => {
      await requisitar('GET', '/api/entradas?mes=8&ano=2026')

      expect(m.primeiraDataComDados).toHaveBeenCalledWith(USUARIO.id)
    })

    it('valida o formato antes do limite: query inválida não consulta o banco', async () => {
      await requisitar('GET', '/api/dashboard/resumo?competencia=agosto')

      expect(m.primeiraDataComDados).not.toHaveBeenCalled()
    })

    it('rotas sem competência não consultam os limites', async () => {
      await requisitar('POST', '/api/saidas', { body: SAIDA })

      expect(m.primeiraDataComDados).not.toHaveBeenCalled()
    })
  })

  describe('confirmação de encerramento de série', () => {
    it('entrega ao controller confirmar convertido para booleano', async () => {
      const comConfirmacao = await requisitar('DELETE', `/api/saidas/${UUID}?confirmar=true`)
      const semConfirmacao = await requisitar('DELETE', `/api/saidas/${UUID}`)

      expect(comConfirmacao.corpo.query).toEqual({ confirmar: true })
      expect(semConfirmacao.corpo.query).toEqual({ confirmar: false })
    })

    it('responde 409 com mesesAfetados quando o controller lança SerieAlteradaError', async () => {
      m.saidas.remover!.mockRejectedValueOnce(new SerieAlteradaError(['2026-10']))

      const { status, corpo } = await requisitar('DELETE', `/api/saidas/${UUID}`)

      expect(status).toBe(409)
      expect(corpo.mesesAfetados).toEqual(['2026-10'])
      expect(corpo.message).toMatch(/meses anteriores não são afetados/)
    })
  })

  describe('métodos e caminhos', () => {
    it('GET /api/cartoes/faturas não é capturado pela rota /:id', async () => {
      const { corpo } = await requisitar('GET', '/api/cartoes/faturas?competencia=2026-08')

      expect(corpo.acao).toBe('cartoes.listarComFaturas')
    })

    it.each([
      ['PATCH', `/api/entradas/${UUID}`],
      ['POST', `/api/saidas/${UUID}`],
      ['GET', `/api/cartoes/${UUID}`],
      ['GET', `/api/faturas/${UUID}/pagar`],
      ['POST', '/api/dashboard/resumo?competencia=2026-08'],
      ['POST', '/api/home/resumo'],
      ['POST', '/api/alertas'],
      ['DELETE', '/api/categorias'],
      ['GET', '/api/auth/login'],
      ['GET', '/api/inexistente'],
    ] as [Metodo, string][])('%s %s não está registrada (404)', async (metodo, caminho) => {
      const { status } = await requisitar(metodo, caminho)

      expect(status).toBe(404)
      for (const acao of todasAsAcoes()) expect(acao).not.toHaveBeenCalled()
    })
  })

  describe('erros dos controllers', () => {
    it('repassa DomainError ao errorHandler via asyncHandler', async () => {
      m.entradas.remover!.mockRejectedValueOnce(new NotFoundError('Entrada'))

      const { status, corpo } = await requisitar('DELETE', `/api/entradas/${UUID}`)

      expect(status).toBe(404)
      expect(corpo).toEqual({ message: 'Entrada não encontrado.' })
    })

    it('responde 500 genérico para erro inesperado', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      m.dashboard.resumo!.mockRejectedValueOnce(new Error('boom'))

      const { status, corpo } = await requisitar('GET', '/api/dashboard/resumo?competencia=2026-08')

      expect(status).toBe(500)
      expect(corpo).toEqual({ message: 'Erro interno do servidor.' })
      consoleError.mockRestore()
    })
  })
})
