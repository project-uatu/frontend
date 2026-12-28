import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod/mini'
import { clearResources, useLiveResource, useResource } from './useResource'

const schema = z.object({ value: z.string() })
let fetches: string[]
beforeEach(() => {
  fetches = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    fetches.push(url)
    return Response.json({ value: `${url} ${fetches.length}` })
  }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const load = async (url: string) => {
  const hook = renderHook(({ url }) => useResource(url, schema), { initialProps: { url } })
  await waitFor(() => expect(hook.result.current.result.status).toBe('ready'))
  return hook
}

it('reuses recent data immediately and requests it again after a minute', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
  await load('/api/a')
  now.mockReturnValue(60999)
  const again = renderHook(() => useResource('/api/a', schema))
  expect(again.result.current.result).toEqual({ status: 'ready', data: { value: '/api/a 1' } })
  await act(async () => {})
  expect(fetches).toHaveLength(1)
  now.mockReturnValue(61000)
  again.rerender()
  expect(again.result.current.result.status).toBe('ready')
  expect(renderHook(() => useResource('/api/a', schema)).result.current.result.status).toBe('loading')
  await waitFor(() => expect(fetches).toHaveLength(2))
})

it('forgets data when cleared and never reuses the session', async () => {
  await load('/api/a')
  clearResources()
  await load('/api/a')
  expect(fetches).toHaveLength(2)
  await load('/auth/session')
  await load('/auth/session')
  expect(fetches).toHaveLength(4)
})

it('does not keep a response requested before the data was cleared', async () => {
  let respond = (_response: Response) => {}
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { respond = resolve })))
  const early = renderHook(() => useResource('/api/a', schema))
  clearResources()
  respond(Response.json({ value: 'outdated' }))
  await waitFor(() => expect(early.result.current.result.status).toBe('ready'))
  const later = renderHook(() => useResource('/api/a', schema))
  expect(later.result.current.result.status).toBe('loading')
  respond(Response.json({ value: 'current' }))
  await waitFor(() => expect(later.result.current.result).toEqual({ status: 'ready', data: { value: 'current' } }))
  expect(renderHook(() => useResource('/api/a', schema)).result.current.result).toEqual({ status: 'ready', data: { value: 'current' } })
})

it('shows cached pages without a loading state and keeps the previous page meanwhile', async () => {
  const { result, rerender } = await load('/api/a')
  rerender({ url: '/api/b' })
  expect(result.current.result.status).toBe('loading')
  expect(result.current.previous).toEqual({ value: '/api/a 1' })
  await waitFor(() => expect(result.current.result).toEqual({ status: 'ready', data: { value: '/api/b 2' } }))
  rerender({ url: '/api/a' })
  expect(result.current.result).toEqual({ status: 'ready', data: { value: '/api/a 1' } })
  await act(async () => {})
  expect(fetches).toHaveLength(2)
})

it('polls active resources and stops when they finish', async () => {
  const liveSchema = z.object({ active: z.boolean() })
  let calls = 0
  let release = (_response: Response) => {}
  vi.stubGlobal('fetch', vi.fn(() => {
    calls++
    if (calls === 1) return new Promise<Response>(resolve => { release = resolve })
    return Promise.resolve(Response.json({ active: false }))
  }))
  const isActive = (data: { active: boolean }) => data.active
  const hook = renderHook(() => useLiveResource('/api/live', liveSchema, isActive, 500))
  await waitFor(() => expect(calls).toBe(1))
  act(() => { release(Response.json({ active: true })) })
  await waitFor(() => expect(hook.result.current.result).toEqual({ status: 'ready', data: { active: true } }))
  await waitFor(() => expect(calls).toBe(2), { timeout: 1000 })
  await waitFor(() => expect(hook.result.current.result).toEqual({ status: 'ready', data: { active: false } }))
  await new Promise(done => setTimeout(done, 50))
  expect(calls).toBe(2)
})

it('refreshes API resources but not session checks after identity changes', async () => {
  await load('/api/a')
  await load('/auth/session')
  expect(fetches).toHaveLength(2)
  act(() => { window.dispatchEvent(new Event('identity-changed')) })
  await waitFor(() => expect(fetches).toHaveLength(3))
  expect(fetches.at(-1)).toBe('/api/a')
})

it('does not reuse failures', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Unavailable' } }, { status: 503 })))
  const { result } = renderHook(() => useResource('/api/a', schema))
  await waitFor(() => expect(result.current.result).toMatchObject({ status: 'error', message: 'Unavailable', statusCode: 503 }))
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ value: 'recovered' })))
  act(() => result.current.retry())
  expect(result.current.result.status).toBe('loading')
  await waitFor(() => expect(result.current.result).toEqual({ status: 'ready', data: { value: 'recovered' } }))
})
