import { useId } from 'react'
import type { z } from 'zod/mini'
import { organizationActivitySchema } from './api'
import { DateFilter } from './DateFilter'
import { EmptyState, Skeleton } from './Feedback'
import { dateRange, defaultDates } from './history'
import { useHistoryState } from './navigation'
import { useResource } from './useResource'

type ActivityData = z.infer<typeof organizationActivitySchema>
type Bucket = ActivityData['data'][number]
type Coverage = Bucket['coverage']
type BucketSize = 'day' | 'week' | 'month'

const coverageLabels: Record<Coverage['status'], string> = {
  complete: 'Coverage complete', partial: 'Partial coverage', unknown: 'Coverage unknown', unavailable: 'Activity unavailable',
}

function formatDate(value: string, includeYear = true) {
  return new Intl.DateTimeFormat('en', {
    timeZone: 'UTC', month: 'short', day: 'numeric', ...(includeYear ? { year: 'numeric' } : {}),
  }).format(new Date(value))
}

function bucketLabel(value: string, bucket: BucketSize) {
  return new Intl.DateTimeFormat('en', {
    timeZone: 'UTC', ...(bucket === 'month' ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' }),
  }).format(new Date(value))
}

function TimelineData({ data, bucket }: { data: ActivityData; bucket: BucketSize }) {
  const { data: buckets, page } = data
  const maximum = Math.max(...buckets.map(item => item.count), 1)
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 12))
  if (buckets.length === 0) {
    const title = page.coverage.status === 'complete' ? 'No activity recorded in this range.'
      : page.coverage.status === 'partial' ? 'No activity recorded in the covered part of this range.'
        : 'No activity data is available for this range.'
    return <EmptyState title={title}>Try another date range or check collection coverage. Missing data is not zero activity.</EmptyState>
  }
  return <>
    <p className="timeline-summary"><strong>{page.total.toLocaleString()}</strong> recorded events · {coverageLabels[page.coverage.status]} · UTC</p>
    <div className="timeline-chart" aria-hidden="true">
      <div className="timeline-bars">{buckets.map((item, index) => {
        const height = item.count > 0 ? Math.max(4, (item.count / maximum) * 100) : item.coverage.status === 'complete' ? 0 : 4
        const showLabel = buckets.length <= 16 || index % labelEvery === 0 || index === buckets.length - 1
        return <div className="timeline-column" key={`${item.start}/${item.end}`}>
          <div className="timeline-bar-track"><div className={`timeline-bar ${item.coverage.status}`} style={{ height: `${height}%` }} title={`${formatDate(item.start)} through ${formatDate(item.end)}: ${item.count.toLocaleString()} recorded events; ${coverageLabels[item.coverage.status]}`} /></div>
          <span className="timeline-label">{showLabel ? bucketLabel(item.start, bucket) : '\u00a0'}</span>
        </div>
      })}</div>
    </div>
    <details className="timeline-data"><summary>View timeline data</summary><div className="table-scroll"><table>
      <caption className="sr-only">Organization activity by time bucket</caption>
      <thead><tr><th>Bucket</th><th className="numeric">Recorded events</th><th>Coverage</th></tr></thead>
      <tbody>{buckets.map(item => <tr key={`${item.start}/${item.end}`}>
        <td><time dateTime={item.start}>{formatDate(item.start)}</time> through <time dateTime={item.end}>{formatDate(item.end)}</time></td>
        <td className="numeric">{item.count.toLocaleString()}</td>
        <td>{coverageLabels[item.coverage.status]}{item.coverage.recorded_through && <small>Recorded through {formatDate(item.coverage.recorded_through)}</small>}</td>
      </tr>)}</tbody>
    </table></div></details>
  </>
}

export default function OrganizationTimeline() {
  const bucketId = useId()
  const initialDates = defaultDates()
  const [range, setRange] = useHistoryState<{ from: string; to: string } | undefined>('organization-timeline-range', dateRange(initialDates.from, initialDates.through))
  const [bucket, setBucket] = useHistoryState<BucketSize>('organization-timeline-bucket', 'week')
  const effectiveRange = range ?? dateRange(initialDates.from, initialDates.through)!
  const params = new URLSearchParams({ from: effectiveRange.from, to: effectiveRange.to, bucket })
  const resource = useResource(`/api/organization/activity?${params}`, organizationActivitySchema)
  return <section className="organization-timeline" aria-labelledby="organization-timeline-title">
    <div className="section-heading"><div><p className="eyebrow">Organization activity</p><h2 id="organization-timeline-title">Activity over time</h2></div>
      <div className="section-controls"><DateFilter label="Activity period" history onChange={setRange} />
        <div className="filter-field"><label htmlFor={bucketId}>Bucket</label><select id={bucketId} value={bucket} onChange={event => setBucket(event.target.value as BucketSize)}>
          <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option>
        </select></div>
      </div>
    </div>
    {resource.result.status === 'error' ? resource.result.statusCode === 404
      ? <EmptyState title="Organization timeline is unavailable">This backend version does not provide the organization activity aggregate. The relationship matrix below is still available.</EmptyState>
      : <div role="alert"><p>{resource.result.message}</p><button onClick={resource.retry}>Retry</button></div>
      : resource.result.status === 'loading' ? <Skeleton label="Loading organization timeline..." />
        : <TimelineData data={resource.result.data} bucket={bucket} />}
  </section>
}
