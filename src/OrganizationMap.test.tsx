import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { OrganizationProject } from './api'
import OrganizationMap from './OrganizationMap'

const alex = { id: '00000000-0000-4000-8000-000000000001', display_name: 'Alex Rivera', event_count: 3 }
const sam = { id: '00000000-0000-4000-8000-000000000003', display_name: 'Sam Chen', event_count: 1 }
const project = (values: Partial<OrganizationProject> = {}): OrganizationProject => ({
  forge: 'github.com', project: 'example/project', event_count: 4, contributor_count: 2, contributors: [alex, sam], ...values,
})
const requests: URL[] = []
const timelineResponse = () => Response.json({ data: [
  { start: '2026-01-01T00:00:00Z', end: '2026-01-08T00:00:00Z', count: 12, coverage: { status: 'complete', from: '2026-01-01T00:00:00Z', to: '2026-01-08T00:00:00Z', recorded_through: '2026-01-08T00:00:00Z' } },
  { start: '2026-01-08T00:00:00Z', end: '2026-01-15T00:00:00Z', count: 0, coverage: { status: 'unknown', from: '2026-01-08T00:00:00Z', to: '2026-01-15T00:00:00Z' } },
  { start: '2026-01-15T00:00:00Z', end: '2026-01-29T00:00:00Z', count: 7, coverage: { status: 'partial', from: '2026-01-15T00:00:00Z', to: '2026-01-29T00:00:00Z', recorded_through: '2026-01-20T00:00:00Z' } },
], page: { total: 19, coverage: { status: 'partial', from: '2026-01-01T00:00:00Z', to: '2026-02-01T00:00:00Z', recorded_through: '2026-01-20T00:00:00Z' } } })
function respond(handler: (url: URL) => Response, timelineHandler: (url: URL) => Response = timelineResponse) {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    const url = new URL(path, 'http://127.0.0.1')
    requests.push(url)
    return url.pathname === '/api/organization/activity' ? timelineHandler(url) : handler(url)
  }))
}
const page = (data: OrganizationProject[], hasMore = false, total = data.length) => Response.json({ data, page: {
  has_more: hasMore, ...(hasMore && { next_cursor: 'next' }), total,
} })
const last = () => [...requests].reverse().find(url => url.pathname !== '/api/organization/activity')!
const activityRequests = () => requests.filter(url => url.pathname === '/api/organization/activity')

afterEach(() => {
  requests.length = 0
  vi.unstubAllGlobals()
})

it('draws project and contributor connections and provides an accessible table', async () => {
  respond(() => page([project(), project({ forge: 'gitlab.com', project: 'another/project', event_count: 1, contributor_count: 1, contributors: [sam] })]))
  const { container } = render(<OrganizationMap />)
  expect(await screen.findByRole('img', { name: 'Selected project and its top contributors' })).toBeVisible()
  expect(container.querySelectorAll('.map-edge')).toHaveLength(2)
  expect(screen.getByRole('table', { name: /People and project relationships on this page/ })).toBeVisible()
  const pickerButton = screen.getByRole('button', { name: /example\/project/ })
  expect(pickerButton).toBeVisible()
  expect(pickerButton).toHaveAttribute('aria-pressed', 'true')
  expect(pickerButton).toHaveAttribute('aria-label', 'example/project on GitHub')
  expect(pickerButton).toHaveAttribute('title', 'github.com / example/project')
  expect(screen.getByRole('button', { name: /another\/project/ })).toHaveAttribute('aria-pressed', 'false')
  const detail = screen.getByRole('complementary', { name: 'Selected project details' })
  expect(within(detail).getByRole('link', { name: /Alex Rivera/ })).toHaveAttribute('href', `/persons/${alex.id}`)
  expect(last().searchParams.get('limit')).toBe('8')
  expect(last().searchParams.get('sort')).toBe('contributors')
  fireEvent.click(screen.getByText('View focused connection data as a table'))
  expect(screen.getByRole('table', { name: 'Selected project and contributor relationships' })).toBeVisible()
})

it('searches and pages through the backend without requesting on every key press', async () => {
  respond(url => url.searchParams.has('cursor')
    ? page([project({ project: 'later/project' })])
    : page([project()], true, 16))
  render(<OrganizationMap />)
  await screen.findByRole('img', { name: 'Selected project and its top contributors' })
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' alex ' } })
  expect(requests.filter(url => url.pathname === '/api/projects')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() => expect(last().searchParams.get('q')).toBe('alex'))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() => expect(last().searchParams.get('cursor')).toBe('next'))
  expect(await screen.findByRole('heading', { name: 'later/project' })).toBeVisible()
})

it('uses full project names for picker accessible names', async () => {
  const first = 'organization/very-long-project-name/one'
  const second = 'organization/very-long-project-name/two'
  respond(() => page([project({ project: first }), project({ project: second })]))
  render(<OrganizationMap />)
  expect(await screen.findByRole('button', { name: `${first} on GitHub` })).toBeVisible()
  expect(screen.getByRole('button', { name: `${second} on GitHub` })).toBeVisible()
})

it('shows the organization timeline with exact values and coverage states', async () => {
  respond(() => page([project()]))
  render(<OrganizationMap />)
  expect(await screen.findByRole('heading', { name: 'Activity over time' })).toBeVisible()
  fireEvent.click(await screen.findByText('View timeline data'))
  expect(screen.getByRole('table', { name: 'Organization activity by time bucket' })).toBeVisible()
  expect(screen.getByText('Coverage unknown')).toBeVisible()
  expect(screen.getAllByText(/Partial coverage/).length).toBeGreaterThan(0)
  expect(document.querySelector('.timeline-bar.unknown')).toHaveStyle({ height: '4%' })
  expect(activityRequests()).toHaveLength(1)
  expect(activityRequests()[0].searchParams.get('bucket')).toBe('week')
  expect(activityRequests()[0].searchParams.has('from')).toBe(true)
  expect(activityRequests()[0].searchParams.has('to')).toBe(true)
  fireEvent.change(screen.getByLabelText('Bucket', { exact: true }), { target: { value: 'day' } })
  await waitFor(() => expect(activityRequests().at(-1)?.searchParams.get('bucket')).toBe('day'))
})

it('keeps the relationship matrix available when the timeline backend is unavailable', async () => {
  respond(() => page([project()]), () => Response.json({ error: { message: 'Not found' } }, { status: 404 }))
  render(<OrganizationMap />)
  expect(await screen.findByText('Organization timeline is unavailable')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Relationship matrix' })).toBeVisible()
})

it('loads the full contributor list only when requested', async () => {
  respond(url => url.pathname === '/api/projects'
    ? page([project({ contributor_count: 12, contributors: [alex] })])
    : Response.json({ data: [alex, sam], page: { has_more: false } }))
  render(<OrganizationMap />)
  const detail = await screen.findByRole('complementary', { name: 'Selected project details' })
  fireEvent.click(within(detail).getByRole('button', { name: 'View all 12 contributors' }))
  await waitFor(() => expect(last().pathname).toBe('/api/projects/contributors'))
  expect(last().searchParams.get('forge')).toBe('github.com')
  expect(last().searchParams.get('project')).toBe('example/project')
  expect(await within(detail).findByRole('link', { name: /Sam Chen/ })).toBeVisible()
})

it('keeps profile links when a contributor has no display name', async () => {
  respond(() => page([project({ contributors: [{ ...alex, display_name: undefined }] })]))
  render(<OrganizationMap />)
  const detail = await screen.findByRole('complementary', { name: 'Selected project details' })
  expect(await within(detail).findByRole('link', { name: new RegExp(alex.id) })).toHaveAttribute('href', `/persons/${alex.id}`)
})
