import { useState } from 'react'
import { z } from 'zod/mini'
import { identityOperationSchema } from './api'
import type { IdentityOperationResult, Session } from './api'
import { clearResources } from './useResource'

export type IdentityOperation = 'identity-claims' | 'rename' | 'split' | 'merge'

export async function submitIdentityOperation(session: Session, personId: string, operation: IdentityOperation, body: unknown, idempotencyKey: string): Promise<IdentityOperationResult> {
  const response = await fetch(`/api/persons/${encodeURIComponent(personId)}/${operation}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf, 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(body),
  })
  if (response.status === 401) window.dispatchEvent(new Event('session-expired'))
  const payload: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const problem = z.object({ error: z.object({ message: z.string() }) }).safeParse(payload)
    throw new Error(problem.success ? problem.data.error.message : 'The identity operation could not be confirmed.')
  }
  const parsed = identityOperationSchema.safeParse(payload)
  if (!parsed.success) throw new Error('The identity operation returned an unexpected response.')
  return parsed.data.data
}

export function useIdentityOperation(session: Session, personId: string, operation: IdentityOperation) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<IdentityOperationResult>()
  const [submission, setSubmission] = useState<{ key: string; body: unknown }>()

  async function run(body: unknown, key: string = crypto.randomUUID()) {
    if (busy) return
    const attempt = { key, body }
    setSubmission(attempt)
    setBusy(true)
    setError('')
    setResult(undefined)
    try {
      const data = await submitIdentityOperation(session, personId, operation, body, key)
      setResult(data)
      setSubmission(undefined)
      clearResources()
      window.dispatchEvent(new Event('identity-changed'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The identity operation could not be confirmed.')
    } finally {
      setBusy(false)
    }
  }

  return {
    busy, error, result, run,
    retry: () => submission ? run(submission.body, submission.key) : undefined,
    reset: () => { setResult(undefined); setError(''); setSubmission(undefined) },
  }
}
