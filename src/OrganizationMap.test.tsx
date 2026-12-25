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
function respond(handler: (url: URL) => Response) {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    const url = new URL(path, 'http://127.0.0.1')
    requests.push(url)
    return handler(url)
  }))
}
const page = (data: OrganizationProject[], hasMore = false, total = data.length) => Response.json({ data, page: {
  has_more: hasMore, ...(hasMore && { next_cursor: 'next' }), total,
} })
const last = () => requests.at(-1)!

afterEach(() => {
  requests.length = 0
  vi.unstubAllGlobals()
})

it('draws project and contributor connections and provides an accessible table', async () => {
  respond(() => page([project(), project({ forge: 'gitlab.com', project: 'another/project', event_count: 1, contributor_count: 1, contributors: [sam] })]))
  const { container } = render(<OrganizationMap />)
  expect(await screen.findByRole('img', { name: 'Projects and their top contributors' })).toBeVisible()
  expect(container.querySelectorAll('.map-edge')).toHaveLength(3)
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
  fireEvent.click(screen.getByText('View map data as a table'))
  expect(screen.getByRole('table', { name: 'Project and contributor relationships on this page' })).toBeVisible()
})

it('searches and pages through the backend without requesting on every key press', async () => {
  respond(url => url.searchParams.has('cursor')
    ? page([project({ project: 'later/project' })])
    : page([project()], true, 16))
  render(<OrganizationMap />)
  await screen.findByRole('img', { name: 'Projects and their top contributors' })
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' alex ' } })
  expect(requests).toHaveLength(1)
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
