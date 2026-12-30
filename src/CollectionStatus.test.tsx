import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { jobsSchema } from './api'
import type { CollectionJob } from './api'
import { CollectionJobs } from './CollectionStatus'

const alex = { id: '00000000-0000-4000-8000-000000000001', display_name: 'Alex Rivera' }
const sam = { id: '00000000-0000-4000-8000-000000000003', display_name: 'Sam Chen' }
const now = '2026-12-25T20:00:00Z'
const job = (values: Partial<CollectionJob> = {}): CollectionJob => ({
  id: '00000000-0000-4000-8000-000000000011', person_id: alex.id, source: 'github_commits', status: 'running',
  attempts: 1, max_attempts: 10, created_at: now, updated_at: now, forge: 'github.com', display_name: alex.display_name,
  scan_mode: 'backfill', progress: { stage: 'commits', completed: 12, total: 50 }, ...values,
})
const totals = { queued: 1, running: 1, succeeded: 0, failed: 1, canceled: 0 }
const response = (data: CollectionJob[], hasMore = false) => Response.json({ data, page: {
  has_more: hasMore, ...(hasMore && { next_cursor: 'next' }), totals,
} })
const requests: URL[] = []
function respond(handler: (url: URL) => Response) {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    const url = new URL(path, 'http://127.0.0.1')
    requests.push(url)
    return handler(url)
  }))
}

afterEach(() => {
  requests.length = 0
  vi.unstubAllGlobals()
})

it('shows organization totals, progress, people and waiting states', async () => {
  respond(() => response([
    job(),
    job({ id: '00000000-0000-4000-8000-000000000012', status: 'queued', progress: undefined, next_attempt_at: '2026-12-25T20:01:00Z', waiting_for: 'rate_limit' }),
    job({ id: '00000000-0000-4000-8000-000000000013', person_id: sam.id, display_name: sam.display_name, status: 'failed', progress: undefined }),
  ]))
  render(<CollectionJobs organization />)
  expect(await screen.findByText(/12 of 50 repositories/)).toBeVisible()
  expect(screen.getByText(/Waiting for a rate limit/)).toBeVisible()
  expect(screen.getByText('1 of 10 attempts used')).toBeVisible()
  expect(screen.getAllByRole('link', { name: 'Alex Rivera' })[0]).toHaveAttribute('href', `/persons/${alex.id}`)
  const summary = screen.getByLabelText('Latest jobs by status')
  expect(within(summary).getByText('Running')).toBeVisible()
  expect(within(summary).getByText('Running').nextElementSibling).toHaveTextContent('1')
  expect(requests[0].pathname).toBe('/api/jobs')
  expect(requests[0].searchParams.get('limit')).toBe('25')
})

it('limits retries to collection admins and keeps the profile usable after a rejected request', async () => {
  const failed = job({ source: 'github_history', status: 'failed', progress: undefined })
  respond(url => url.pathname.endsWith('/retry') ? new Response(null, { status: 429 }) : response([failed]))
  const session = { user: { name: 'Admin', canManageEmployees: true, canManageIdentities: true }, csrf: 'csrf' }
  const { rerender } = render(<CollectionJobs personId={alex.id} session={session} />)
  expect(await screen.findByText('Failed')).toBeVisible()
  expect(screen.queryByRole('button', { name: /Retry collection/ })).toBeNull()
  rerender(<CollectionJobs personId={alex.id} session={{ ...session, user: { ...session.user, canRetryCollection: true } }} />)
  const button = screen.getByRole('button', { name: /Retry collection for Alex Rivera on github.com/ })
  expect(button).toHaveTextContent(/^Retry$/)
  fireEvent.click(button)
  expect(button).toBeDisabled()
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests')
  expect(button).toBeEnabled()
  expect(requests.at(-1)?.pathname).toBe(`/api/jobs/${failed.id}/retry`)
})

it('filters a person and pages through the job list', async () => {
  respond(url => url.searchParams.has('cursor')
    ? response([job({ id: '00000000-0000-4000-8000-000000000014', status: 'succeeded', progress: undefined })])
    : response([job({ status: 'queued', progress: undefined, next_attempt_at: '2026-12-25T20:01:00Z', waiting_for: 'retry' })], true))
  render(<CollectionJobs personId={alex.id} />)
  expect(await screen.findByText(/Retrying/)).toBeVisible()
  expect(requests[0].searchParams.get('person_id')).toBe(alex.id)
  expect(screen.queryByRole('columnheader', { name: 'Employee' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() => expect(requests.at(-1)?.searchParams.get('cursor')).toBe('next'))
  expect(await screen.findByText('Completed')).toBeVisible()
})

it('keeps the profile link when a display name is missing', async () => {
  respond(() => response([job({ display_name: undefined })]))
  render(<CollectionJobs organization />)
  expect(await screen.findByRole('link', { name: alex.id })).toHaveAttribute('href', `/persons/${alex.id}`)
})

it('requires both progress counts and the organization totals', () => {
  const valid = { data: [job()], page: { has_more: false, totals } }
  expect(jobsSchema.safeParse(valid).success).toBe(true)
  expect(jobsSchema.safeParse({ ...valid, data: [job({ progress: { stage: 'commits', completed: 12 } })] }).success).toBe(false)
  expect(jobsSchema.safeParse({ data: [], page: { has_more: false } }).success).toBe(false)
})
