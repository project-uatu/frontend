import { z } from 'zod/mini'

const count = z.int().check(z.nonnegative())
const page = z.object({ has_more: z.boolean(), next_cursor: z.optional(z.string()) })
  .check(z.refine(value => !value.has_more || Boolean(value.next_cursor), 'Missing continuation cursor'))
const person = z.object({
  id: z.uuid(),
  display_name: z.optional(z.string()),
  created_at: z.iso.datetime({ offset: true }),
})
const source = z.object({
  source: z.string(),
  status: z.enum(['complete', 'partial']),
  gap_count: count,
  recorded_at: z.iso.datetime({ offset: true }),
  from: z.optional(z.string()),
  to: z.optional(z.string()),
})
export const sessionSchema = z.object({
  user: z.object({ name: z.string(), canManageEmployees: z._default(z.boolean(), false), canManageIdentities: z.optional(z.boolean()), canRetryCollection: z.optional(z.boolean()) }),
  csrf: z.string(),
})
export const peopleSchema = z.object({
  data: z.array(z.extend(person, { sources: z.array(source), project_count: count })),
  page,
})
export const personSchema = z.object({ data: z.extend(person, { sources: z.array(source) }) })
export const personSummarySchema = z.object({ data: z.array(person), page })
const identityOperationResult = z.object({
  operation_id: z.uuid(),
  normalizer_version: z.optional(z.int().check(z.nonnegative())),
  collection_job_ids: z.optional(z.array(z.uuid())),
})
export const identityOperationSchema = z.object({ data: identityOperationResult })
export const countsSchema = z.object({
  data: z.array(z.object({
    forge_instance_id: z.uuid(),
    date: z.iso.datetime({ offset: true }),
    metric: z.string(),
    kind: z.optional(z.string()),
    value: count,
    observed_at: z.iso.datetime({ offset: true }),
  })),
})
export const coverageSchema = z.object({
  data: z.array(z.object({
    forge_instance_id: z.uuid(),
    source: z.string(),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    status: z.string(),
    gap_reason: z.optional(z.string()),
    scope: z.string(),
    recorded_at: z.iso.datetime({ offset: true }),
  })),
})
export const activitySchema = z.object({
  data: z.array(z.object({
    event_id: z.uuid(),
    kind: z.string(),
    role: z.string(),
    occurred_at: z.iso.datetime({ offset: true }),
    project: z.string(),
    title: z.string(),
    url: z.string(),
  })),
  page,
})
export const projectsSchema = z.object({
  data: z.array(z.object({ project: z.string(), count })),
  page,
})
const contributor = z.object({
  id: z.uuid(),
  display_name: z.optional(z.string()),
  event_count: count,
})
const organizationProject = z.object({
  forge: z.string(),
  project: z.string(),
  event_count: count,
  contributor_count: count,
  contributors: z.array(contributor),
})
export const organizationProjectsSchema = z.object({
  data: z.array(organizationProject),
  page: z.intersection(page, z.object({ total: count })),
})
export const projectContributorsSchema = z.object({ data: z.array(contributor), page })
const jobProgress = z.object({
  stage: z.enum(['account', 'contributions', 'releases', 'contribution_counts', 'commits']),
  completed: z.optional(count),
  total: z.optional(count),
}).check(z.refine(value => (value.completed === undefined) === (value.total === undefined), 'Progress needs both counts'))
export const collectionJobSchema = z.object({
  id: z.uuid(),
  person_id: z.uuid(),
  source: z.string(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled']),
  attempts: z.int().check(z.nonnegative()),
  max_attempts: z.int().check(z.nonnegative()),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
  forge: z.optional(z.string()),
  display_name: z.optional(z.string()),
  scan_mode: z.optional(z.enum(['backfill', 'incremental'])),
  next_attempt_at: z.optional(z.iso.datetime({ offset: true })),
  waiting_for: z.optional(z.enum(['retry', 'rate_limit'])),
  progress: z.optional(jobProgress),
})
export const jobsSchema = z.object({
  data: z.array(collectionJobSchema),
  page: z.intersection(page, z.object({
    totals: z.object({
      queued: count, running: count, succeeded: count, failed: count, canceled: count,
    }),
  })),
})
const coverageStatus = z.enum(['complete', 'partial', 'unknown', 'unavailable'])
const coverage = z.object({
  status: coverageStatus,
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  recorded_through: z.optional(z.iso.datetime({ offset: true })),
})
export const organizationActivitySchema = z.object({
  data: z.array(z.object({
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    count: count,
    coverage,
  })),
  page: z.object({ total: count, coverage }),
})
export type PersonSummary = z.infer<typeof personSummarySchema>['data'][number]
export type IdentityOperationResult = z.infer<typeof identityOperationResult>
export type OrganizationProject = z.infer<typeof organizationProject>
export type CollectionJob = z.infer<typeof collectionJobSchema>
export type Session = z.infer<typeof sessionSchema>
export type Count = z.infer<typeof countsSchema>['data'][number]

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function get<T>(url: string, schema: z.ZodMiniType<T>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('session-expired'))
    const body: unknown = await response.json()
    const error = z.object({ error: z.object({ message: z.string() }) }).safeParse(body)
    throw new ApiError(error.success ? error.data.error.message : 'Unable to load data', response.status)
  }
  const parsed = schema.safeParse(await response.json())
  if (!parsed.success) throw new Error('The service returned an unexpected data format')
  return parsed.data
}

export function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined
  } catch {
    return undefined
  }
}
