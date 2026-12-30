import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { Config } from './config.ts'
import { isHistorySource } from './historySource.ts'

const jobResponse = z.object({ data: z.object({
  id: z.uuid(), person_id: z.uuid(), status: z.string(), source: z.string(), forge: z.string(),
}) })

export function collection(config: Config) {
  const router = express.Router()
  const limit = rateLimit({ windowMs: 60000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false })
  router.post('/jobs/:id/retry', (req, res, next) => {
    if (!req.session.user || !config.collectionAdminSubjects.has(req.session.user.subject)
      || req.headers.origin !== config.appUrl.origin || !req.session.csrf || req.headers['x-csrf-token'] !== req.session.csrf) {
      res.sendStatus(403)
      return
    }
    next()
  }, limit, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id)
    if (!id.success || Object.keys(req.query).length || req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) {
      res.sendStatus(400)
      return
    }
    const headers = { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json' }
    const abandoned = new AbortController()
    res.on('close', () => abandoned.abort())
    const signal = AbortSignal.any([abandoned.signal, AbortSignal.timeout(10000)])
    try {
      const jobId = id.data.toLowerCase()
      const lookup = await fetch(new URL(`/v1/jobs/${jobId}`, config.backendUrl), { headers, signal, redirect: 'error' })
      if (!lookup.ok) {
        res.sendStatus(lookup.status === 404 ? 404 : 502)
        return
      }
      const { data: job } = jobResponse.parse(await lookup.json())
      if (job.id !== jobId || job.status !== 'failed' || !isHistorySource(job)) {
        res.sendStatus(409)
        return
      }
      const url = new URL(`/v1/persons/${job.person_id}/sync`, config.backendUrl)
      url.searchParams.set('forge', job.forge)
      const sync = await fetch(url, {
        method: 'POST', signal, redirect: 'error',
        headers: { ...headers, 'Idempotency-Key': `retry-history:${jobId}` },
      })
      if (sync.status !== 202) {
        res.sendStatus([404, 409, 429, 503].includes(sync.status) ? sync.status : 502)
        return
      }
      const { data: accepted } = jobResponse.parse(await sync.json())
      if (accepted.person_id !== job.person_id || accepted.forge !== job.forge || accepted.source !== job.source) {
        res.sendStatus(502)
        return
      }
      res.status(202).json({ data: { id: accepted.id } })
    } catch {
      if (!abandoned.signal.aborted) res.sendStatus(502)
    }
  })
  return router
}
