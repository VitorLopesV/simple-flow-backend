import { Router } from 'express'

import { asyncHandler } from '../../../shared/utils/asyncHandler'
import { cartoesController } from '../controllers/cartoesController'
import { authMiddleware } from '../middlewares/authMiddleware'
import { daCompetencia, limiteDeCompetencia } from '../middlewares/limiteDeCompetencia'
import { validate } from '../middlewares/validate'
import {
  atualizarTransacoesEmLoteSchema,
  cartaoIdParamSchema,
  cartaoPayloadSchema,
  faturaFiltroQuerySchema,
  removerTransacoesEmLoteSchema,
  transacaoCartaoParamsSchema,
  transacaoCartaoPayloadSchema,
} from '../schemas/cartao.schema'
import { confirmacaoQuerySchema, idParamSchema } from '../schemas/common.schema'

export const cartoesRoutes = Router()

cartoesRoutes.use(authMiddleware)

// Segue o caminho real usado por frontend/src/services/cartaoService.ts (GET /cartoes/faturas
// com query competencia/cartaoId), não o /cartoes/:id/faturas documentado originalmente no README.
cartoesRoutes.get(
  '/faturas',
  validate(faturaFiltroQuerySchema, 'query'),
  limiteDeCompetencia(daCompetencia),
  asyncHandler(cartoesController.listarComFaturas),
)
// Débitos do cartão: mesmo formato de uma saída, mas presos ao cartão — só por aqui
// eles podem ser criados, editados ou removidos (na aba Saídas a fatura é só leitura).
cartoesRoutes.post(
  '/:cartaoId/transacoes',
  validate(cartaoIdParamSchema, 'params'),
  validate(transacaoCartaoPayloadSchema),
  asyncHandler(cartoesController.criarTransacao),
)
// Em lote: registradas antes das rotas com `/:id` (o `lote` não pode ser lido como id).
cartoesRoutes.patch(
  '/:cartaoId/transacoes/lote',
  validate(cartaoIdParamSchema, 'params'),
  validate(confirmacaoQuerySchema, 'query'),
  validate(atualizarTransacoesEmLoteSchema),
  asyncHandler(cartoesController.atualizarTransacoesEmLote),
)
cartoesRoutes.post(
  '/:cartaoId/transacoes/lote/remover',
  validate(cartaoIdParamSchema, 'params'),
  validate(confirmacaoQuerySchema, 'query'),
  validate(removerTransacoesEmLoteSchema),
  asyncHandler(cartoesController.removerTransacoesEmLote),
)
cartoesRoutes.put(
  '/:cartaoId/transacoes/:id',
  validate(transacaoCartaoParamsSchema, 'params'),
  validate(confirmacaoQuerySchema, 'query'),
  validate(transacaoCartaoPayloadSchema),
  asyncHandler(cartoesController.atualizarTransacao),
)
cartoesRoutes.delete(
  '/:cartaoId/transacoes/:id',
  validate(transacaoCartaoParamsSchema, 'params'),
  validate(confirmacaoQuerySchema, 'query'),
  asyncHandler(cartoesController.removerTransacao),
)

cartoesRoutes.get('/', asyncHandler(cartoesController.listar))
cartoesRoutes.post('/', validate(cartaoPayloadSchema), asyncHandler(cartoesController.criar))
cartoesRoutes.put(
  '/:id',
  validate(idParamSchema, 'params'),
  validate(cartaoPayloadSchema),
  asyncHandler(cartoesController.atualizar),
)
cartoesRoutes.delete('/:id', validate(idParamSchema, 'params'), asyncHandler(cartoesController.remover))
