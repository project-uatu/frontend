import type { z } from 'zod/mini'
import { jobsSchema } from './api'
import type { CollectionJob, Session } from './api'
import { useState } from 'react'
import { isHistorySource } from '../server/historySource'
import { EmptyState, Result, Skeleton } from './Feedback'
import { readableLabel } from './labels'
import { usePageTitle, usePaging } from './navigation'
import Pager from './Pager'
import { useLiveResource } from './useResource'

const stages: Record<string, string> = {
  account: 'Account', contributions: 'Contributions', releases: 'Releases',
  contribution_counts: 'Contribution counts', commits: 'Commits',
}
const statuses = ['running', 'queued', 'failed', 'succeeded', 'canceled'] as const

function hasActiveJobs(data: z.infer<typeof jobsSchema>) {
  // Totals cover every page, not just the rows currently on screen.
  return data.page.totals.queued > 0 || data.page.totals.running > 0
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('en', {
    timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(value))
}

function statusLabel(status: CollectionJob['status']) {
  return status === 'succeeded' ? 'Completed' : status.charAt(0).toUpperCase() + status.slice(1)
}

function sourceLabel(job: CollectionJob) {
  const label = readableLabel(job.source)
  const forge = job.forge ? readableLabel(job.forge) : ''
  return forge && !label.toLowerCase().includes(forge.toLowerCase()) ? `${label} · ${forge}` : label
}

function progressLabel(job: CollectionJob) {
  const progress = job.progress
  if (!progress) return ''
  const stage = stages[progress.stage] ?? readableLabel(progress.stage)
  if (progress.completed === undefined || progress.total === undefined) return stage
  return `${stage}: ${progress.completed.toLocaleString()} of ${progress.total.toLocaleString()} repositories`
}

function collectionJobDescription(job: CollectionJob) {
  const progress = progressLabel(job)
  if (job.status === 'running') return `Collecting${progress ? ` · ${progress}` : ''}`
  if (job.status === 'succeeded') return progress ? `Finished · ${progress}` : 'Finished'
  if (job.status === 'failed') return `${job.attempts} of ${job.max_attempts} attempts used`
  if (job.status === 'canceled') return 'Collection canceled'
  if (job.next_attempt_at) {
    const when = `${formatTime(job.next_attempt_at)} UTC`
    if (job.waiting_for === 'rate_limit') return `Waiting for a rate limit · until ${when}`
    if (job.waiting_for === 'retry') return `Retrying · at ${when}`
    return `Waiting · until ${when}`
  }
  return 'Waiting for a collector'
}

function CollectionTotals({ totals }: { totals: z.infer<typeof jobsSchema>['page']['totals'] }) {
  const labels: Record<(typeof statuses)[number], string> = {
    running: 'Running', queued: 'Waiting', failed: 'Failed', succeeded: 'Completed', canceled: 'Canceled',
  }
  return <dl className="collection-totals" aria-label="Latest jobs by status">
    {statuses.map(status => <div key={status}><dt>{labels[status]}</dt><dd>{totals[status].toLocaleString()}</dd></div>)}
  </dl>
}

function RetryCollection({ job, csrf, refresh }: { job: CollectionJob; csrf: string; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function retry() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/jobs/${job.id}/retry`, {
        method: 'POST', headers: { 'X-CSRF-Token': csrf }, redirect: 'error', signal: AbortSignal.timeout(15000),
      })
      if (response.status === 202) {
        refresh()
        return
      }
      if (response.status === 401 || response.status === 403) setError('Sign in with collection permissions to retry.')
      else if (response.status === 429) setError('Too many requests. Try again in a minute.')
      else if (response.status === 409 || response.status === 404) {
        setError('Cannot retry this job. Check the account and any active collection.')
        refresh()
      } else throw new Error()
    } catch {
      setError('Could not confirm the retry. Check collection status or try again.')
    } finally {
      setBusy(false)
    }
  }
  return <>
    <button className="job-retry" type="button" disabled={busy} onClick={retry} aria-label={`Retry collection for ${job.display_name || job.person_id} on ${job.forge}`}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 4v6h6M3.5 10a9 9 0 1 1 2 8" />
      </svg>
      {busy ? 'Retrying…' : 'Retry'}
    </button>
    {error && <p role="alert">{error}</p>}
  </>
}

export function CollectionJobs({ personId, organization = false, session }: { personId?: string; organization?: boolean; session?: Session }) {
  const [cursors, setCursors] = usePaging(personId ? 'person-collection-page' : 'organization-collection-page', personId ?? 'organization')
  const params = new URLSearchParams({ limit: '25' })
  if (personId) params.set('person_id', personId)
  if (cursors.length) params.set('cursor', cursors[cursors.length - 1])
  const resource = useLiveResource(`/api/jobs?${params}`, jobsSchema, hasActiveJobs)
  const loading = resource.result.status === 'loading'
  const data = resource.result.status === 'ready' ? resource.result.data : loading ? resource.previous : undefined
  const result = data ? { status: 'ready', data } as const : resource.result
  return <Result result={result} retry={resource.retry} loading={<Skeleton label="Loading collection status..." />}>{page => <>
    {organization && <CollectionTotals totals={page.page.totals} />}
    {loading && <p className="section-hint" role="status">Refreshing collection status...</p>}
    {page.data.length === 0 ? <EmptyState title={personId ? 'No collection jobs recorded for this person yet.' : 'No collection jobs recorded yet.'}>
      Jobs appear when collection is queued. A queued job can be waiting for a collector.
    </EmptyState> : <div className="table-scroll"><table className="collection-jobs">
      <caption className="sr-only">Latest collection job for each person and source</caption>
      <thead><tr>{organization && <th>Employee</th>}<th>Source</th><th>State</th><th>Details</th><th>Updated</th></tr></thead>
      <tbody>{page.data.map(job => <tr key={job.id}>
        {organization && <td><a href={`/persons/${job.person_id}`}>{job.display_name || job.person_id}</a></td>}
        <td>{sourceLabel(job)}</td>
        <td><span className={`job-state ${job.status}`}>{statusLabel(job.status)}</span></td>
        <td><div className="job-details"><span>{collectionJobDescription(job)}</span>
          {session?.user.canRetryCollection && job.status === 'failed' && isHistorySource(job) &&
            <RetryCollection job={job} csrf={session.csrf} refresh={resource.retry} />}
        </div></td>
        <td className="job-updated"><time dateTime={job.updated_at}>{formatTime(job.updated_at)} UTC</time></td>
      </tr>)}</tbody>
    </table></div>}
    {(cursors.length > 0 || page.page.has_more) && <Pager page={page.page} cursors={cursors} setCursors={next => { if (!loading) setCursors(next) }} label="Collection pagination" />}
  </>}</Result>
}

export function PersonCollection({ id, session }: { id: string; session: Session }) {
  return <section className="panel" id="collection-status">
    <div className="section-heading"><div><p className="eyebrow">Collection</p><h2>Collection status</h2></div><a href="/status">Organization status</a></div>
    <p className="section-hint">The latest job for each source. This refreshes while collection is active. Progress describes the current scan, not the amount of data.</p>
    <CollectionJobs personId={id} session={session} />
  </section>
}

export function CollectionStatusPage({ session }: { session: Session }) {
  usePageTitle('Collection status')
  return <section className="panel">
    <p className="eyebrow">Your organization</p><h1>Collection status</h1>
    <p className="muted">The latest collection job for each person and source. Counts are jobs, not people: one person can have a job for each source.</p>
    <p className="section-hint">Queued jobs can be waiting for a collector. This page does not show whether the collector itself is running, and the API does not expose failure reasons or repository names.</p>
    <CollectionJobs organization session={session} />
  </section>
}
