import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Session } from './api'
import IdentityAdministration from './IdentityAdministration'

const person = { id: '00000000-0000-4000-8000-000000000001', display_name: 'Alex Rivera', created_at: '2025-01-01T00:00:00Z', sources: [] }
const target = { id: '00000000-0000-4000-8000-000000000002', display_name: 'Sam Chen', created_at: '2025-01-02T00:00:00Z' }
const admin: Session = { user: { name: 'Admin', canManageEmployees: false, canManageIdentities: true }, csrf: 'test-csrf' }
const operationResponse = () => Response.json({ data: { operation_id: '00000000-0000-4000-8000-000000000009', normalizer_version: 2 } }, { status: 201 })
const requests: { url: URL; init?: RequestInit }[] = []

function mockFetch(operationHandler?: () => Response | Promise<Response>) {
  vi.stubGlobal('crypto', { randomUUID: () => '00000000-0000-4000-8000-000000000009' })
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    const url = new URL(path, 'http://127.0.0.1')
    requests.push({ url, init })
    if (url.pathname === '/api/persons') return Response.json({ data: [person, target], page: { has_more: false } })
    if (operationHandler) return operationHandler()
    return operationResponse()
  }))
}

afterEach(() => {
  requests.length = 0
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('shows the panel only to identity administrators', () => {
  const { container } = render(<IdentityAdministration session={admin} person={person} />)
  expect(screen.getByRole('heading', { name: 'Identity administration' })).toBeVisible()
  const nonAdmin: Session = { ...admin, user: { ...admin.user, canManageIdentities: false } }
  const other = render(<IdentityAdministration session={nonAdmin} person={person} />)
  expect(other.container).toBeEmptyDOMElement()
  expect(container).not.toBeEmptyDOMElement()
})

it('submits an identity claim with CSRF and idempotency headers', async () => {
  mockFetch()
  render(<IdentityAdministration session={admin} person={person} />)
  fireEvent.click(screen.getByRole('button', { name: 'Claim identity' }))
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'new-login' } })
  fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }))
  expect(await screen.findByText(/Identity operation accepted/)).toBeVisible()
  const call = requests.find(request => request.url.pathname.endsWith('/identity-claims'))
  expect(call?.init?.method).toBe('POST')
  expect(JSON.parse(call?.init?.body as string)).toMatchObject({ kind: 'login', value: 'new-login', disposition: 'proposed' })
  expect(call?.init?.headers).toMatchObject({ 'X-CSRF-Token': 'test-csrf', 'Idempotency-Key': expect.any(String) })
})

it('retries the same operation with the same idempotency key', async () => {
  let attempts = 0
  mockFetch(() => {
    attempts++
    if (attempts === 1) throw new Error('offline')
    return operationResponse()
  })
  render(<IdentityAdministration session={admin} person={person} />)
  fireEvent.click(screen.getByRole('button', { name: 'Claim identity' }))
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'new-login' } })
  fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('offline')
  fireEvent.click(screen.getByRole('button', { name: 'Retry same operation' }))
  expect(await screen.findByText(/Identity operation accepted/)).toBeVisible()
  const calls = requests.filter(request => request.url.pathname.endsWith('/identity-claims'))
  expect(calls).toHaveLength(2)
  expect(calls[0].init?.headers).toMatchObject({ 'Idempotency-Key': expect.any(String) })
  expect(calls[1].init?.headers).toEqual(calls[0].init?.headers)
})

it('merges into a person selected through search', async () => {
  mockFetch()
  render(<IdentityAdministration session={admin} person={person} />)
  fireEvent.click(screen.getByRole('button', { name: 'Merge person' }))
  const results = await screen.findByRole('list')
  expect(within(results).queryByRole('button', { name: /Alex Rivera/ })).not.toBeInTheDocument()
  fireEvent.click(await within(results).findByRole('button', { name: /Sam Chen/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Merge into selected person' }))
  expect(await screen.findByText(/Identity operation accepted/)).toBeVisible()
  const call = requests.find(request => request.url.pathname.endsWith('/merge'))
  expect(JSON.parse(call?.init?.body as string)).toEqual({ target_person_id: target.id })
})

it('splits explicitly entered keys to a new person', async () => {
  mockFetch()
  render(<IdentityAdministration session={admin} person={person} />)
  fireEvent.click(screen.getByRole('button', { name: 'Split identities' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add identity key' }))
  fireEvent.change(screen.getAllByLabelText('Value')[0], { target: { value: 'old-login' } })
  fireEvent.change(screen.getByLabelText('New person display name (optional)'), { target: { value: 'New Person' } })
  fireEvent.click(screen.getByRole('button', { name: 'Submit split' }))
  expect(await screen.findByText(/Identity operation accepted/)).toBeVisible()
  const call = requests.find(request => request.url.pathname.endsWith('/split'))
  expect(JSON.parse(call?.init?.body as string)).toEqual({ keys: [{ kind: 'login', value: 'old-login', forge: 'github.com' }], display_name: 'New Person' })
})

it('refreshes resources when an identity operation succeeds', async () => {
  mockFetch()
  const listener = vi.fn()
  window.addEventListener('identity-changed', listener)
  render(<IdentityAdministration session={admin} person={person} />)
  fireEvent.click(screen.getByRole('button', { name: 'Claim identity' }))
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'new-login' } })
  fireEvent.click(screen.getByRole('button', { name: 'Submit claim' }))
  await waitFor(() => expect(listener).toHaveBeenCalled())
  window.removeEventListener('identity-changed', listener)
})
