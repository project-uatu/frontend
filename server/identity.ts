import express from 'express'
import type { ErrorRequestHandler, RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { Config } from './config.ts'

const uuid = z.uuid()
const forge = z.string().trim().min(1).max(253).regex(/^[a-z0-9.-]+$/i)
const kind = z.enum(['login', 'email', 'account_id'])
const identifier = z.strictObject({
  kind,
  value: z.string().trim().min(1).max(320),
  forge: forge.optional(),
})
const claim = z.strictObject({
  kind,
  value: z.string().trim().min(1).max(320),
  forge: forge.optional(),
  disposition: z.enum(['proposed', 'rejected', 'conflict', 'accepted']).optional(),
  reviewed_by: z.string().trim().min(1).max(200).optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
})
const rename = z.strictObject({
  forge: forge.optional(),
  account_id: z.string().trim().min(1).max(128),
  login: z.string().trim().min(1).max(255),
})
const split = z.strictObject({
  target_person_id: uuid.optional(),
  display_name: z.string().max(200).optional(),
  keys: z.array(identifier).min(1).max(100),
})
const merge = z.strictObject({ target_person_id: uuid })
const operationResponse = z.object({ data: z.object({ operation_id: uuid }) })

type Operation = 'identity-claims' | 'rename' | 'split' | 'merge'
const operationSchemas: Record<Operation, z.ZodType<unknown>> = {
  'identity-claims': claim,
  rename,
  split,
  merge,
}

function validOperation(operation: Operation, input: unknown, sourcePersonId: string) {
  if (operation === 'identity-claims') {
    const value = input as z.infer<typeof claim>
    if (value.kind === 'email' && value.forge) return false
    if (value.disposition === 'accepted' && !value.reviewed_by) return false
    if (value.disposition !== 'accepted' && value.reviewed_by) return false
  }
  if (operation === 'split') {
    const value = input as z.infer<typeof split>
    if (value.keys.some(key => key.kind === 'email' && key.forge)) return false
  }
  if (operation === 'merge' && (input as z.infer<typeof merge>).target_person_id === sourcePersonId) return false
  return true
}

export function identity(config: Config) {
  const router = express.Router()
  const authorize: RequestHandler = (req, res, next) => {
    if (!req.session.user || !config.identityAdminSubjects.has(req.session.user.subject)) {
      res.status(403).json({ error: { message: 'Identity administrator access is required' } })
      return
    }
    if (req.headers.origin !== config.appUrl.origin || !req.session.csrf || req.headers['x-csrf-token'] !== req.session.csrf) {
      res.status(403).json({ error: { message: 'Invalid identity administration request' } })
      return
    }
    next()
  }
  const operationLimit = rateLimit({
    windowMs: 60000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { message: 'Too many identity operations. Try again shortly.' } },
  })
  for (const operation of Object.keys(operationSchemas) as Operation[]) {
    router.post(`/persons/:id/${operation}`, authorize, operationLimit, express.json({ limit: '16kb' }), async (req, res) => {
      const personId = uuid.safeParse(req.params.id)
      const idempotencyKey = req.headers['idempotency-key']
      if (!personId.success || typeof idempotencyKey !== 'string' || idempotencyKey.length < 1 || idempotencyKey.length > 200 || Object.keys(req.query).length || !req.is('application/json')) {
        res.status(400).json({ error: { message: 'Provide a valid person, JSON body, and idempotency key' } })
        return
      }
      const input = operationSchemas[operation].safeParse(req.body)
      if (!input.success || !validOperation(operation, input.data, personId.data) || res.destroyed) {
        if (!res.destroyed) res.status(400).json({ error: { message: 'The identity operation request is invalid' } })
        return
      }
      const abandoned = new AbortController()
      res.on('close', () => abandoned.abort())
      try {
        const upstream = await fetch(new URL(`/v1/persons/${encodeURIComponent(personId.data)}/${operation}`, config.backendUrl), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(input.data), signal: AbortSignal.any([AbortSignal.timeout(10000), abandoned.signal]), redirect: 'error',
        })
        const body: unknown = await upstream.json().catch(() => undefined)
        if (!upstream.ok) {
          const status = [400, 404, 409, 429, 503].includes(upstream.status) ? upstream.status : 502
          console.error(JSON.stringify({ event: 'identity_operation_rejected', operation, status: upstream.status, requestId: res.locals.requestId }))
          res.status(status).json({ error: { message: status === 409 ? 'The identity operation conflicts with existing assignments.'
            : status === 404 ? 'The person or forge was not found.'
              : status === 400 ? 'The identity operation request is invalid.'
                : 'The identity operation could not be confirmed.' } })
          return
        }
        if (!operationResponse.safeParse(body).success) {
          console.error(JSON.stringify({ event: 'identity_operation_invalid_response', operation, requestId: res.locals.requestId }))
          res.status(502).json({ error: { message: 'The identity operation returned an unexpected response.' } })
          return
        }
        console.info(JSON.stringify({ event: 'identity_operation_accepted', operation, requestId: res.locals.requestId }))
        res.status(upstream.status).json(body)
      } catch {
        if (abandoned.signal.aborted) return
        console.error(JSON.stringify({ event: 'identity_operation_unconfirmed', operation, requestId: res.locals.requestId }))
        res.status(502).json({ error: { message: 'The identity operation could not be confirmed. Check the employee directory before trying again.' } })
      }
    })
  }
  const onError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: { message: 'Invalid JSON request' } })
    } else if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
      res.status(413).json({ error: { message: 'Identity operation request is too large' } })
    } else next(error)
  }
  router.use(onError)
  return router
}
