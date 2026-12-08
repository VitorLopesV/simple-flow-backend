import { z } from 'zod'

export const cartaoPayloadSchema = z.object({
  nome: z.string().min(1, 'Informe o nome do cartão.'),
  bandeira: z.enum(['VISA', 'MASTERCARD', 'ELO', 'AMEX', 'HIPERCARD']),
  ultimosDigitos: z.string().regex(/^\d{4}$/, 'Informe os 4 últimos dígitos.'),
  limite: z.number().min(0, 'O limite não pode ser negativo.'),
  diaFechamento: z.number().int().min(1).max(31),
  diaVencimento: z.number().int().min(1).max(28),
  cor: z.string().min(1),
  ativo: z.boolean(),
})

export const faturaFiltroQuerySchema = z.object({
  competencia: z.string().regex(/^\d{4}-\d{2}$/, 'Competência inválida, use o formato YYYY-MM.'),
  cartaoId: z.string().uuid().optional(),
})

/**
 * Débito lançado no cartão — mesmos campos de uma saída, sem forma de pagamento
 * (é sempre o cartão) e sem situação (quem é paga é a fatura).
 */
const tipoTransacaoCartaoSchema = z.enum([
  'TRANSPORTE',
  'ALIMENTACAO',
  'LAZER',
  'CONTA',
  'POUPANCA',
  'ACOES',
  'FARMACIA',
  'EDUCACAO',
  'COMPRAS',
  'ASSINATURA',
  'OUTROS',
])

export const transacaoCartaoPayloadSchema = z.object({
  descricao: z.string().min(1, 'Informe a descrição.'),
  valor: z.number().positive('O valor deve ser positivo.'),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida, use o formato YYYY-MM-DD.'),
  categoriaId: z.string().uuid('Categoria inválida.'),
  tipo: tipoTransacaoCartaoSchema,
  parcelaAtual: z.number().int().min(1).default(1),
  totalParcelas: z.number().int().min(1).default(1),
  recorrente: z.boolean(),
  observacao: z.string().optional().nullable(),
})

export const cartaoIdParamSchema = z.object({
  cartaoId: z.string().uuid('Cartão inválido.'),
})

export const transacaoCartaoParamsSchema = z.object({
  cartaoId: z.string().uuid('Cartão inválido.'),
  id: z.string().uuid('Identificador inválido.'),
})

/** Teto de transações por requisição em lote — mantém a escrita e a resposta num tamanho previsível. */
export const MAX_TRANSACOES_EM_LOTE = 200

const idsEmLoteSchema = z
  .array(z.string().uuid('Identificador inválido.'))
  .min(1, 'Informe ao menos uma transação.')
  .max(MAX_TRANSACOES_EM_LOTE, `Informe no máximo ${MAX_TRANSACOES_EM_LOTE} transações por vez.`)
  .refine((ids) => new Set(ids).size === ids.length, 'Não repita transações na lista.')

/** Remoção em lote: só os ids (`POST` porque `DELETE` com corpo não é confiável nos proxies). */
export const removerTransacoesEmLoteSchema = z.object({
  ids: idsEmLoteSchema,
})

/** Edição em lote: só categoria e tipo mudam; os demais campos seguem pela rota individual. */
export const atualizarTransacoesEmLoteSchema = z
  .object({
    ids: idsEmLoteSchema,
    categoriaId: z.string().uuid('Categoria inválida.').optional(),
    tipo: tipoTransacaoCartaoSchema.optional(),
  })
  .refine((dados) => dados.categoriaId !== undefined || dados.tipo !== undefined, {
    message: 'Informe a categoria e/ou o tipo a alterar.',
  })
