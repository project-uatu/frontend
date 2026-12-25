import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OrganizationProject } from './api'
import ProjectsDirectory from './ProjectsDirectory'

const alex = { id: '00000000-0000-4000-8000-000000000001', display_name: 'Alex Rivera', event_count: 3 }
const sam = { id: '00000000-0000-4000-8000-000000000002', display_name: 'Sam Chen', event_count: 1 }
const project = (values: Partial<OrganizationProject> = {}): OrganizationProject => ({
  forge: 'github.com', project: 'example/project', event_count: 3, contributor_count: 2, contributors: [alex, sam], ...values,
})
const requests: URL[] = []
function respond(handler: (url: URL) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    const url = new URL(path, 'http://127.0.0.1')
    requests.push(url)
    return handler(url)
  }))
}
const list = (data: OrganizationProject[], page: object = { has_more: false, total: data.length }) => Response.json({ data, page })
const last = () => Object.fromEntries(requests.at(-1)!.searchParams)

beforeEach(() => {
  requests.length = 0
  // jsdom does not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
})
afterEach(() => vi.unstubAllGlobals())

it('loads one page and shows backend totals, forges and contributors', async () => {
  respond(() => list([project(), project({ forge: 'gitlab.com', event_count: 1500, contributor_count: 1, contributors: [alex] })]))
  render(<ProjectsDirectory />)
  expect(screen.getByText('Loading projects...')).toBeInTheDocument()
  expect(await screen.findByText('2 projects recorded')).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(last()).toEqual({ sort: 'contributors', order: 'desc', limit: '25' })
  const [, github, gitlab] = screen.getAllByRole('row')
  expect(within(github).getByText('GitHub')).toBeVisible()
  expect(within(github).getByText('2 employees')).toBeVisible()
  expect(within(github).getByRole('cell', { name: '3' })).toHaveClass('numeric')
  expect(within(gitlab).getByText('GitLab')).toBeVisible()
  expect(within(gitlab).getByRole('cell', { name: '1,500' })).toBeVisible()
  expect(within(gitlab).getByRole('link', { name: 'Alex Rivera' })).toHaveAttribute('href', `/persons/${alex.id}`)
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

it('searches, sorts and pages through the backend and returns to the first page', async () => {
  respond(url => url.searchParams.has('cursor')
    ? list([project({ project: 'later/project' })], { has_more: false, total: 26 })
    : list([project()], { has_more: true, next_cursor: 'next', total: 26 }))
  render(<ProjectsDirectory />)
  expect(await screen.findByText('Page 1 of 2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('later/project')).toBeVisible()
  expect(last()).toMatchObject({ cursor: 'next' })
  expect(screen.getByText('Page 2 of 2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(await screen.findByText('Page 1 of 2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByText('Page 2 of 2')).toBeVisible()
  const heading = screen.getByRole('button', { name: 'Project' })
  heading.focus()
  fireEvent.click(heading)
  expect(await screen.findByText('example/project')).toBeVisible()
  expect(last()).toEqual({ sort: 'project', order: 'asc', limit: '25' })
  expect(screen.getByRole('columnheader', { name: 'Project' })).toHaveAttribute('aria-sort', 'ascending')
  expect(heading).toHaveFocus()
  fireEvent.click(heading)
  await waitFor(() => expect(last()).toMatchObject({ sort: 'project', order: 'desc' }))
  fireEvent.click(screen.getByRole('button', { name: 'Recorded events' }))
  await waitFor(() => expect(last()).toMatchObject({ sort: 'events', order: 'desc' }))
  const before = requests.length
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' alex ' } })
  expect(requests).toHaveLength(before)
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() => expect(last()).toEqual({ sort: 'events', order: 'desc', limit: '25', q: 'alex' }))
  expect(await screen.findByText('26 projects matching your search')).toBeVisible()
})

it('keeps the current page while loading and ignores paging until it is ready', async () => {
  let release = () => {}
  respond(async url => {
    if (url.searchParams.get('sort') === 'events') await new Promise<void>(done => { release = done })
    return list([project()], { has_more: true, next_cursor: 'next', total: 26 })
  })
  render(<ProjectsDirectory />)
  await screen.findByText('Page 1 of 2')
  fireEvent.click(screen.getByRole('button', { name: 'Recorded events' }))
  expect(screen.getByText('example/project').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
  release()
  await waitFor(() => expect(screen.getByText('example/project').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'false'))
  expect(requests).toHaveLength(2)
})

it('uses the preview when it is complete and otherwise pages through all contributors', async () => {
  respond(url => url.pathname === '/api/projects'
    ? list([project({ project: 'group/a&b', contributor_count: 30 }), project({ project: 'small/project' })])
    : Response.json(url.searchParams.has('cursor')
      ? { data: [{ id: alex.id, event_count: 1 }], page: { has_more: false } }
      : { data: [alex], page: { has_more: true, next_cursor: 'more' } }))
  render(<ProjectsDirectory />)
  fireEvent.click(await screen.findByRole('button', { name: 'small/project' }))
  const small = screen.getByRole('dialog', { name: 'small/project' })
  expect(within(small).getByRole('link', { name: /Sam Chen.*1 recorded event$/ })).toBeVisible()
  expect(requests).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'and 28 more' }))
  const large = screen.getByRole('dialog', { name: 'group/a&b' })
  expect(await within(large).findByRole('link', { name: /Alex Rivera.*3 recorded events$/ })).toBeVisible()
  expect(last()).toEqual({ forge: 'github.com', project: 'group/a&b', limit: '25' })
  fireEvent.click(within(large).getByRole('button', { name: 'Next' }))
  expect(await within(large).findByRole('link', { name: new RegExp(alex.id) })).toBeVisible()
  expect(last()).toMatchObject({ cursor: 'more' })
})

it('shows request failures with retry and distinguishes empty results', async () => {
  let failing = true
  respond(() => failing
    ? Response.json({ error: { message: 'Contribution service is unavailable' } }, { status: 503 })
    : list([]))
  render(<ProjectsDirectory />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Contribution service is unavailable')
  expect(screen.queryByText(/0 projects/)).not.toBeInTheDocument()
  failing = false
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No contributed projects recorded yet.')).toBeVisible()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'absent' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(await screen.findByText('No projects match this search.')).toBeVisible()
})
