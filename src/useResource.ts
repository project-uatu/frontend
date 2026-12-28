import { useCallback, useEffect, useState } from 'react'
import type { z } from 'zod/mini'
import { ApiError, get } from './api'

export type Resource<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; statusCode?: number }
  | { status: 'ready'; data: T }

// Long enough to make going back instant, short enough that collection progress shows up.
const maxAge = 60000
const maxEntries = 100
const resources = new Map<string, { schema: unknown; data: unknown; loadedAt: number }>()

let generation = 0

export function clearResources() {
  generation++
  resources.clear()
}

function cached<T>(url: string, schema: z.ZodMiniType<T>): Resource<T> | undefined {
  const entry = resources.get(url)
  if (!entry || entry.schema !== schema || Date.now() - entry.loadedAt >= maxAge) return undefined
  return { status: 'ready', data: entry.data as T }
}

function remember(url: string, schema: unknown, data: unknown) {
  // The session is never reused: it must be checked again after signing out.
  if (!url.startsWith('/api/')) return
  resources.delete(url)
  resources.set(url, { schema, data, loadedAt: Date.now() })
  if (resources.size > maxEntries) resources.delete(resources.keys().next().value!)
}

export function useResource<T>(url: string, schema: z.ZodMiniType<T>) {
  const [attempt, setAttempt] = useState(0)
  const [stored, setState] = useState(() => ({
    url, attempt, value: cached(url, schema) ?? { status: 'loading' } as Resource<T>, previous: undefined as T | undefined,
  }))
  let state = stored
  if (state.url !== url || state.attempt !== attempt) {
    state = {
      url, attempt, value: cached(url, schema) ?? { status: 'loading' },
      previous: state.value.status === 'ready' ? state.value.data : state.value.status === 'loading' ? state.previous : undefined,
    }
    setState(state)
  }
  useEffect(() => {
    const controller = new AbortController()
    const settle = (value: Resource<T>) => {
      if (!controller.signal.aborted) setState(current => ({
        url, attempt, value,
        previous: value.status === 'error' ? current.value.status === 'ready' ? current.value.data : current.previous : undefined,
      }))
    }
    const hit = cached(url, schema)
    const requestedIn = generation
    const load = hit?.status === 'ready' ? Promise.resolve(hit.data) : get(url, schema, controller.signal).then(data => {
      // A response requested before the data was cleared may already be outdated.
      if (!controller.signal.aborted && requestedIn === generation) remember(url, schema, data)
      return data
    })
    load.then(
      data => settle({ status: 'ready', data }),
      (error: unknown) => settle({
        status: 'error',
        message: error instanceof Error ? error.message : 'Unable to load data',
        statusCode: error instanceof ApiError ? error.status : undefined,
      }),
    )
    return () => controller.abort()
  }, [url, schema, attempt])
  useEffect(() => {
    if (!url.startsWith('/api/')) return
    const refresh = () => {
      resources.delete(url)
      setAttempt(value => value + 1)
    }
    window.addEventListener('identity-changed', refresh)
    return () => window.removeEventListener('identity-changed', refresh)
  }, [url])
  const retry = useCallback(() => {
    // A manual refresh and a poll must not reuse the response they are refreshing.
    resources.delete(url)
    setAttempt(value => value + 1)
  }, [url])
  return {
    result: state.value,
    previous: state.value.status === 'ready' ? state.value.data : state.previous,
    retry,
  }
}

// Polls only while the caller says there is active work. The current page stays
// visible while a refresh is in flight; an error stops polling until Retry.
export function useLiveResource<T>(url: string, schema: z.ZodMiniType<T>, isActive: (data: T) => boolean, interval = 5000) {
  const resource = useResource(url, schema)
  const { retry } = resource
  useEffect(() => {
    // Revalidate cached lists on entry without restarting an uncached request.
    if (cached(url, schema)) retry()
  }, [url, schema, retry])
  const data = resource.result.status === 'ready' ? resource.result.data : undefined
  useEffect(() => {
    if (!data || !isActive(data)) return
    const timer = window.setInterval(retry, interval)
    return () => window.clearInterval(timer)
  }, [data, isActive, interval, retry])
  return resource
}
