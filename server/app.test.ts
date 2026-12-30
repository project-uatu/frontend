import { once } from 'node:events'
import type { Server, ServerResponse } from 'node:http'
import session from 'express-session'
import { z } from 'zod'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, finishApp } from './app.ts'
import { loadConfig } from './config.ts'
import type { IdentityProvider } from './oidc.ts'

const config = loadConfig({
  APP_URL: 'http://127.0.0.1:3000',
  UATU_BACKEND_URL: 'http://127.0.0.1:8080',
  UATU_API_KEY: 'test-only-backend-key-not-a-real-secret',
  SESSION_SECRET: 'test-only-session-key-not-a-real-secret',
  SESSION_DATABASE_URL: 'postgres://localhost/test',
  OIDC_ISSUER: 'http://127.0.0.1:4000',
  OIDC_CLIENT_ID: 'test-client',
  OIDC_CLIENT_SECRET: 'test-secret',
  OIDC_ALLOWED_SUBJECTS: 'reader',
})
const servers: Server[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  await Promise.all(servers.splice(0).map(server => new Promise<void>((done, reject) => {
    server.close(error => error ? reject(error) : done())
    server.closeAllConnections()
  })))
})
async function start(subject = 'reader', store: session.Store = new session.MemoryStore(), adminSubjects: string[] = [], identityAdminSubjects: string[] = [], collectionAdmins: string[] = []) {
  const provider: IdentityProvider = {
    authorizationUrl: vi.fn(async () => new URL('https://idp.example/authorize')),
    authenticate: vi.fn(async () => ({ subject, name: 'OSPO reader' })),
  }
  const app = createApp({ ...config, adminSubjects: new Set(adminSubjects), identityAdminSubjects: new Set(identityAdminSubjects), collectionAdminSubjects: new Set(collectionAdmins) }, store, provider)
  finishApp(app)
  const server = app.listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing listener')
  return { base: `http://127.0.0.1:${address.port}`, provider }
}
function cookie(response: Response) {
  const value = response.headers.get('set-cookie')?.split(';')[0]
  if (!value) throw new Error('Missing session cookie')
  return value
}
async function login(base: string) {
  const begin = await fetch(`${base}/auth/login`, { redirect: 'manual' })
  const response = await fetch(`${base}/auth/callback?code=test`, { headers: { Cookie: cookie(begin) }, redirect: 'manual' })
  expect(response.headers.get('location')).toBe('/')
  return cookie(response)
}

describe('BFF session boundary', () => {
  it('serves health without sessions and denies anonymous API access', async () => {
    const { base } = await start()
    const health = await fetch(`${base}/healthz`)
    expect(health.status).toBe(200)
    expect(health.headers.get('set-cookie')).toBeNull()
    const response = await fetch(`${base}/api/persons`)
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-request-id')).toBeTruthy()
  })
  it('exposes identity administration independently from onboarding permission', async () => {
    const { base } = await start('reader', new session.MemoryStore(), [], ['reader'])
    const authenticated = await login(base)
    const response = await fetch(`${base}/auth/session`, { headers: { Cookie: authenticated } })
    const body = z.object({ user: z.object({ canManageEmployees: z.boolean(), canManageIdentities: z.boolean() }) }).parse(await response.json())
    expect(body.user.canManageEmployees).toBe(false)
    expect(body.user.canManageIdentities).toBe(true)
  })
  it('rejects unsolicited callbacks and unapproved identities', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { base, provider } = await start('outsider')
    const unsolicited = await fetch(`${base}/auth/callback?code=test`, { redirect: 'manual' })
    expect(unsolicited.headers.get('location')).toContain('expired')
    expect(provider.authenticate).not.toHaveBeenCalled()
    const begin = await fetch(`${base}/auth/login`, { redirect: 'manual' })
    const denied = await fetch(`${base}/auth/callback?code=test`, { headers: { Cookie: cookie(begin) }, redirect: 'manual' })
    expect(denied.headers.get('location')).toContain('denied')
    expect((await fetch(`${base}/auth/session`, { headers: { Cookie: cookie(begin) } })).status).toBe(401)
  })
  it('rotates the session, requires CSRF and origin checks, and invalidates logout', async () => {
    const { base } = await start()
    const authenticated = await login(base)
    const response = await fetch(`${base}/auth/session`, { headers: { Cookie: authenticated } })
    const body = z.object({ user: z.object({ name: z.string() }), csrf: z.string() }).parse(await response.json())
    expect(body.user.name).toBe('OSPO reader')
    const forbidden = await fetch(`${base}/auth/logout`, { method: 'POST', headers: { Cookie: authenticated } })
    expect(forbidden.status).toBe(403)
    const crossOrigin = await fetch(`${base}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: authenticated, Origin: 'https://untrusted.example', 'X-CSRF-Token': body.csrf },
    })
    expect(crossOrigin.status).toBe(403)
    const logout = await fetch(`${base}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: authenticated, Origin: config.appUrl.origin, 'X-CSRF-Token': body.csrf },
    })
    expect(logout.status).toBe(204)
    expect((await fetch(`${base}/auth/session`, { headers: { Cookie: authenticated } })).status).toBe(401)
  })
  it('rejects expired server sessions', async () => {
    const store = new session.MemoryStore()
    const { base } = await start('reader', store)
    const authenticated = await login(base)
    const records = await new Promise<{ [sid: string]: session.SessionData }>((done, reject) => {
      store.all((error, sessions) => {
        if (error) reject(error)
        else if (sessions && !Array.isArray(sessions)) done(sessions)
        else reject(new Error('Unexpected store result'))
      })
    })
    for (const [id, record] of Object.entries(records)) {
      record.expiresAt = Date.now() - 1
      await new Promise<void>((done, reject) => store.set(id, record, error => error ? reject(error) : done()))
    }
    expect((await fetch(`${base}/api/persons`, { headers: { Cookie: authenticated } })).status).toBe(401)
  })
  it('fails explicitly if session storage is unavailable', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = new session.MemoryStore()
    const { base } = await start('reader', store)
    const authenticated = await login(base)
    vi.spyOn(store, 'get').mockImplementation((_id, callback) => callback(new Error('private connection details')))
    const response = await fetch(`${base}/api/persons`, { headers: { Cookie: authenticated } })
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('private connection details')
    expect(log).toHaveBeenCalled()
  })
  it('only forwards allowlisted GET routes and injects the key server-side', async () => {
    const { base } = await start()
    const authenticated = await login(base)
    const headers = { Cookie: authenticated }
    expect((await fetch(`${base}/api/jobs/test`, { headers })).status).toBe(404)
    expect((await fetch(`${base}/api/persons`, { headers, method: 'POST' })).status).toBe(403)
    expect((await fetch(`${base}/api/persons?token=secret`, { headers })).status).toBe(400)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({ data: [], page: { has_more: false } }))
    vi.stubGlobal('fetch', upstream)
    const response = await originalFetch(`${base}/api/persons?q=alex`, { headers })
    expect(response.status).toBe(200)
    const [url, options] = upstream.mock.calls[0]
    expect(url.href).toBe('http://127.0.0.1:8080/v1/persons?q=alex')
    expect(options.headers).toEqual({ Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json' })
    expect(JSON.stringify(await response.json())).not.toContain(config.apiKey)
  })

  describe('employee onboarding', () => {
    async function admin() {
      const { base } = await start('reader', new session.MemoryStore(), ['reader'])
      const authenticated = await login(base)
      const sessionResponse = await fetch(`${base}/auth/session`, { headers: { Cookie: authenticated } })
      const current = z.object({ csrf: z.string(), user: z.object({ canManageEmployees: z.boolean() }) }).parse(await sessionResponse.json())
      expect(current.user.canManageEmployees).toBe(true)
      return { base, headers: { Cookie: authenticated, Origin: config.appUrl.origin, 'X-CSRF-Token': current.csrf, 'Content-Type': 'application/json' } }
    }
    const input = { forge: 'github.com', login: 'example-user', display_name: 'Example Employee' }
    const created = { data: {
      person: { id: '00000000-0000-4000-8000-000000000001', display_name: 'Example Employee' },
      job: { id: '00000000-0000-4000-8000-000000000002', status: 'queued' },
    } }
    it('denies anonymous and non-admin writes and reports read-only capability', async () => {
      const { base } = await start()
      expect((await fetch(`${base}/api/persons`, { method: 'POST' })).status).toBe(401)
      const authenticated = await login(base)
      const response = await fetch(`${base}/auth/session`, { headers: { Cookie: authenticated } })
      expect(await response.json()).toMatchObject({ user: { canManageEmployees: false } })
      expect((await fetch(`${base}/api/persons`, { method: 'POST', headers: { Cookie: authenticated }, body: JSON.stringify(input) })).status).toBe(403)
    })
    it('rejects missing CSRF, wrong origins, unsupported queries and invalid bodies without forwarding', async () => {
      const { base, headers } = await admin()
      const originalFetch = globalThis.fetch
      const upstream = vi.fn()
      vi.stubGlobal('fetch', upstream)
      const post = (path: string, override: Record<string, string> = {}, body = JSON.stringify(input)) =>
        originalFetch(`${base}${path}`, { method: 'POST', headers: { ...headers, ...override }, body })
      expect((await post('/api/persons', { 'X-CSRF-Token': '' })).status).toBe(403)
      expect((await post('/api/persons', { Origin: 'https://evil.example' })).status).toBe(403)
      expect((await post('/api/persons?unexpected=1')).status).toBe(400)
      expect((await post('/api/persons', {}, '{"login":')).status).toBe(400)
      expect((await post('/api/persons', {}, JSON.stringify({ ...input, admin: true }))).status).toBe(400)
      expect((await post('/api/persons', {}, JSON.stringify({ ...input, login: 'https://github.com/user' }))).status).toBe(400)
      expect((await post('/api/persons', {}, JSON.stringify({ ...input, display_name: 'x'.repeat(5000) }))).status).toBe(413)
      expect(upstream).not.toHaveBeenCalled()
    })
    it('only forwards validated onboarding to the fixed backend endpoint and returns confirmed creation', async () => {
      const { base, headers } = await admin()
      const originalFetch = globalThis.fetch
      const upstream = vi.fn(async (_url: URL, _options: RequestInit) => Response.json(created, { status: 201 }))
      vi.stubGlobal('fetch', upstream)
      vi.spyOn(console, 'info').mockImplementation(() => {})
      const response = await originalFetch(`${base}/api/persons`, { method: 'POST', headers, body: JSON.stringify(input) })
      expect(response.status).toBe(201)
      expect(await response.json()).toEqual(created)
      const [url, options] = upstream.mock.calls[0]
      expect(url.href).toBe('http://127.0.0.1:8080/v1/persons')
      expect(options.method).toBe('POST')
      expect(options.redirect).toBe('error')
      expect(options.body).toBe(JSON.stringify(input))
      expect(options.headers).toMatchObject({ Authorization: `Bearer ${config.apiKey}` })
      expect((await originalFetch(`${base}/api/persons/${created.data.person.id}`, { method: 'DELETE', headers })).status).toBe(405)
    })
    it('reports identity conflicts safely and never retries uncertain writes', async () => {
      const { base, headers } = await admin()
      const originalFetch = globalThis.fetch
      const upstream = vi.fn()
        .mockResolvedValueOnce(Response.json({ secret: 'private backend details' }, { status: 409 }))
        .mockRejectedValueOnce(new Error('private connection details'))
        .mockResolvedValueOnce(Response.json({ secret: 'unexpected response' }, { status: 201 }))
      vi.stubGlobal('fetch', upstream)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const post = () => originalFetch(`${base}/api/persons`, { method: 'POST', headers, body: JSON.stringify(input) })
      const conflict = await post()
      expect(conflict.status).toBe(409)
      expect(await conflict.text()).toContain('already assigned')
      for (let index = 0; index < 2; index++) {
        const uncertain = await post()
        expect(uncertain.status).toBe(502)
        expect(await uncertain.text()).toContain('Check the employee directory')
      }
      expect(upstream).toHaveBeenCalledTimes(3)
    })
  })
  it('expands all-history activity bounds and preserves filters and cursors', async () => {
    const { base } = await start()
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn(async (_url: URL) => Response.json({ data: [], page: { has_more: false } }))
    vi.stubGlobal('fetch', upstream)
    const path = '/api/persons/00000000-0000-4000-8000-000000000001/activity'
    const response = await originalFetch(`${base}${path}?limit=25&cursor=next&kind=commit_authored`, { headers: { Cookie: authenticated } })
    expect(response.status).toBe(200)
    const [url] = upstream.mock.calls[0]
    expect(url.searchParams.get('from')).toBe('0001-01-01T00:00:00.000001Z')
    expect(url.searchParams.get('to')).toBe('9999-12-31T23:59:59.999999Z')
    expect(url.searchParams.get('cursor')).toBe('next')
    expect(url.searchParams.get('kind')).toBe('commit_authored')
    const ranged = await originalFetch(`${base}${path}?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z`, { headers: { Cookie: authenticated } })
    expect(ranged.status).toBe(200)
    expect(upstream.mock.calls[1][0].searchParams.get('from')).toBe('2026-01-01T00:00:00Z')
  })
  it('forwards only the listed organization project routes with encoded names', async () => {
    const { base } = await start()
    const path = '/api/projects/contributors?forge=gitlab.com&project=group%2Fsub%2Fapp%26x'
    expect((await fetch(`${base}${path}`)).status).toBe(401)
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn(async (_url: URL) => Response.json({ data: [], page: { has_more: false } }))
    vi.stubGlobal('fetch', upstream)
    const request = (target: string) => originalFetch(`${base}${target}`, { headers: { Cookie: authenticated } })
    expect((await request(path)).status).toBe(200)
    expect(upstream.mock.calls[0][0].pathname).toBe('/v1/projects/contributors')
    expect(upstream.mock.calls[0][0].searchParams.get('project')).toBe('group/sub/app&x')
    expect((await request('/api/projects?sort=events&order=desc')).status).toBe(200)
    expect(upstream.mock.calls[1][0].href).toBe('http://127.0.0.1:8080/v1/projects?sort=events&order=desc')
    for (const unknown of ['/api/projects/', '/api/projects/other', '/api/constructor']) {
      expect((await request(unknown)).status).toBe(404)
    }
    expect(upstream).toHaveBeenCalledTimes(2)
  })
  it('forwards the collection job list with its filters', async () => {
    const { base } = await start()
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn(async (_url: URL) => Response.json({ data: [], page: { has_more: false, totals: {} } }))
    vi.stubGlobal('fetch', upstream)
    const response = await originalFetch(`${base}/api/jobs?person_id=00000000-0000-4000-8000-000000000001&status=running&limit=25`, { headers: { Cookie: authenticated } })
    expect(response.status).toBe(200)
    expect(upstream.mock.calls[0][0].pathname).toBe('/v1/jobs')
    expect(upstream.mock.calls[0][0].searchParams.get('person_id')).toBe('00000000-0000-4000-8000-000000000001')
    expect(upstream.mock.calls[0][0].searchParams.get('status')).toBe('running')
    expect((await originalFetch(`${base}/api/jobs/00000000-0000-4000-8000-000000000001`, { headers: { Cookie: authenticated } })).status).toBe(404)
  })
  it('forwards organization activity queries with bounded dates and buckets', async () => {
    const { base } = await start()
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn(async (_url: URL) => Response.json({ data: [], page: { total: 0, coverage: { status: 'unknown', from: '2026-01-01T00:00:00Z', to: '2026-02-01T00:00:00Z' } } }))
    vi.stubGlobal('fetch', upstream)
    const response = await originalFetch(`${base}/api/organization/activity?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z&bucket=week`, { headers: { Cookie: authenticated } })
    expect(response.status).toBe(200)
    expect(upstream.mock.calls[0][0].pathname).toBe('/v1/organization/activity')
    expect(upstream.mock.calls[0][0].searchParams.get('bucket')).toBe('week')
    expect((await originalFetch(`${base}/api/organization/activity?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z&bucket=year`, { headers: { Cookie: authenticated } })).status).toBe(400)
  })
  it('cancels the backend request when the browser leaves', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { base } = await start()
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn((_url: URL, options: RequestInit) => new Promise<Response>((_done, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('Aborted')))
    }))
    vi.stubGlobal('fetch', upstream)
    const browser = new AbortController()
    const request = originalFetch(`${base}/api/projects`, { headers: { Cookie: authenticated }, signal: browser.signal })
    await vi.waitFor(() => expect(upstream).toHaveBeenCalled())
    expect(upstream.mock.calls[0][1].signal?.aborted).toBe(false)
    browser.abort()
    await expect(request).rejects.toThrow()
    await vi.waitFor(() => expect(upstream.mock.calls[0][1].signal?.aborted).toBe(true))
    await new Promise(done => setImmediate(done))
    expect(errors).not.toHaveBeenCalled()
  })
  it('does not start a backend request when the browser left during the session lookup', async () => {
    const store = new session.MemoryStore()
    const { base } = await start('reader', store)
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    const upstream = vi.fn(async () => Response.json({ data: [], page: { has_more: false } }))
    vi.stubGlobal('fetch', upstream)
    const lookup = store.get.bind(store)
    let release = () => {}
    const waiting = vi.spyOn(store, 'get').mockImplementation((id, callback) => { release = () => lookup(id, callback) })
    const left = new Promise(done => servers[0].once('request', (_req, res: ServerResponse) => res.once('close', done)))
    const browser = new AbortController()
    const request = originalFetch(`${base}/api/projects`, { headers: { Cookie: authenticated }, signal: browser.signal })
    await vi.waitFor(() => expect(waiting).toHaveBeenCalled())
    browser.abort()
    await expect(request).rejects.toThrow()
    await left
    release()
    await new Promise(done => setTimeout(done, 50))
    expect(upstream).not.toHaveBeenCalled()
  })
  it('redacts backend failures and never follows redirects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { base } = await start()
    const authenticated = await login(base)
    const originalFetch = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async () => new Response('sensitive backend details', { status: 500 })))
    const response = await originalFetch(`${base}/api/persons`, { headers: { Cookie: authenticated } })
    expect(response.status).toBe(502)
    expect(await response.text()).not.toContain('sensitive')
  })
})

describe('collection retries', () => {
  const realFetch = globalThis.fetch
  const job = { id: '00000000-0000-4000-8000-000000000011', person_id: '00000000-0000-4000-8000-000000000001',
    source: 'forgejo_history', forge: 'codeberg.org', status: 'failed' }
  async function context(allowed = true) {
    const { base } = await start('reader', new session.MemoryStore(), ['reader'], ['reader'], allowed ? ['reader'] : [])
    const Cookie = await login(base)
    const response = await realFetch(`${base}/auth/session`, { headers: { Cookie } })
    const { csrf, user } = await response.json() as { csrf: string; user: { canRetryCollection: boolean } }
    expect(user.canRetryCollection).toBe(allowed)
    return (headers = {}, query = '') => realFetch(`${base}/api/jobs/${job.id}/retry${query}`, {
      method: 'POST', headers: { Cookie, Origin: config.appUrl.origin, 'X-CSRF-Token': csrf, ...headers },
    })
  }
  it('requires independent permission, origin and CSRF and rejects forge overrides', async () => {
    const denied = await context(false)
    const retry = await context()
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    expect((await denied()).status).toBe(403)
    expect((await retry({ Origin: 'https://example.org' })).status).toBe(403)
    expect((await retry({ 'X-CSRF-Token': '-' })).status).toBe(403)
    expect((await retry({}, '?forge=github.com')).status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })
  it('looks up the failed job and binds duplicate requests to one forge sync', async () => {
    const retry = await context()
    const upstream = vi.fn(async (_url: URL, init: RequestInit) => init.method === 'POST'
      ? Response.json({ data: { ...job, status: 'queued', id: job.person_id } }, { status: 202 })
      : Response.json({ data: job }))
    vi.stubGlobal('fetch', upstream)
    for (let i = 0; i < 2; i++) {
      expect((await retry()).status).toBe(202)
      expect(upstream.mock.calls[i * 2][0].pathname).toBe(`/v1/jobs/${job.id}`)
      const [url, init] = upstream.mock.calls[i * 2 + 1]
      expect(url.pathname + url.search).toBe(`/v1/persons/${job.person_id}/sync?forge=codeberg.org`)
      expect(new Headers(init.headers).get('Idempotency-Key')).toBe(`retry-history:${job.id}`)
      expect(init.body).toBeUndefined()
    }
  })
  it('never triggers history sync for running jobs or failed commits', async () => {
    const retry = await context()
    const upstream = vi.fn().mockResolvedValueOnce(Response.json({ data: { ...job, status: 'running' } }))
      .mockResolvedValueOnce(Response.json({ data: { ...job, source: 'github_commits', forge: 'github.com' } }))
    vi.stubGlobal('fetch', upstream)
    expect((await retry()).status).toBe(409)
    expect((await retry()).status).toBe(409)
    expect(upstream).toHaveBeenCalledTimes(2)
  })
})

describe('identity administration', () => {
  const source = '00000000-0000-4000-8000-000000000001'
  const target = '00000000-0000-4000-8000-000000000002'
  const realFetch = globalThis.fetch

  async function context(identityAdmins = ['reader']) {
    const { base } = await start('reader', new session.MemoryStore(), [], identityAdmins)
    const cookie = await login(base)
    const response = await realFetch(`${base}/auth/session`, { headers: { Cookie: cookie } })
    const sessionBody = await response.json() as { csrf: string }
    return { base, cookie, csrf: sessionBody.csrf }
  }

  function request(base: string, cookie: string, csrf: string, operation: string, body: unknown, headers: Record<string, string> = {}) {
    return realFetch(`${base}/api/persons/${source}/${operation}`, {
      method: 'POST',
      headers: {
        Cookie: cookie, Origin: config.appUrl.origin, 'X-CSRF-Token': csrf,
        'Content-Type': 'application/json', 'Idempotency-Key': 'identity-test-key', ...headers,
      },
      body: JSON.stringify(body),
    })
  }

  it('allows identity admins and forwards merge operations with idempotency', async () => {
    const { base, cookie, csrf } = await context()
    const upstream = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({ data: { operation_id: '00000000-0000-4000-8000-000000000009' } }, { status: 201 }))
    vi.stubGlobal('fetch', upstream)
    const response = await request(base, cookie, csrf, 'merge', { target_person_id: target })
    expect(response.status).toBe(201)
    expect(upstream.mock.calls[0][0].pathname).toBe(`/v1/persons/${source}/merge`)
    const [, init] = upstream.mock.calls[0]!
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('identity-test-key')
    expect(JSON.parse(init.body as string)).toEqual({ target_person_id: target })
  })

  it('rejects non-admins and invalid CSRF without contacting the backend', async () => {
    const admin = await context()
    const nonAdmin = await context([])
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    expect((await request(nonAdmin.base, nonAdmin.cookie, nonAdmin.csrf, 'merge', { target_person_id: target })).status).toBe(403)
    expect((await request(admin.base, admin.cookie, 'wrong', 'merge', { target_person_id: target })).status).toBe(403)
    expect(upstream).not.toHaveBeenCalled()
  })

  it.each([
    ['identity-claims', { kind: 'login', value: 'alice' }],
    ['rename', { account_id: '12345', login: 'new-login' }],
    ['split', { keys: [{ kind: 'login', value: 'alice' }] }],
  ])('forwards %s operations', async (operation, body) => {
    const { base, cookie, csrf } = await context()
    const upstream = vi.fn(async (_url: URL) => Response.json({ data: { operation_id: '00000000-0000-4000-8000-000000000009' } }, { status: 201 }))
    vi.stubGlobal('fetch', upstream)
    expect((await request(base, cookie, csrf, operation, body)).status).toBe(201)
    expect(upstream.mock.calls[0]![0].pathname).toBe(`/v1/persons/${source}/${operation}`)
  })

  it.each([
    ['identity-claims', { kind: 'login', value: 'alice', disposition: 'accepted' }],
    ['identity-claims', { kind: 'email', value: 'a@example.com', forge: 'github.com' }],
    ['split', { keys: [{ kind: 'email', value: 'a@example.com', forge: 'github.com' }] }],
    ['merge', { target_person_id: source }],
  ])('rejects invalid %s payloads', async (operation, body) => {
    const { base, cookie, csrf } = await context()
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    expect((await request(base, cookie, csrf, operation, body)).status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('requires idempotency keys and valid JSON', async () => {
    const { base, cookie, csrf } = await context()
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    expect((await request(base, cookie, csrf, 'merge', { target_person_id: target }, { 'Idempotency-Key': '' })).status).toBe(400)
    const response = await realFetch(`${base}/api/persons/${source}/merge`, {
      method: 'POST', headers: { Cookie: cookie, Origin: config.appUrl.origin, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', 'Idempotency-Key': 'key' }, body: '{',
    })
    expect(response.status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('maps conflicts and unconfirmed operations safely', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { base, cookie, csrf } = await context()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'sensitive' } }, { status: 409 })))
    const conflict = await request(base, cookie, csrf, 'merge', { target_person_id: target })
    expect(conflict.status).toBe(409)
    expect(await conflict.text()).not.toContain('sensitive')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const failed = await request(base, cookie, csrf, 'merge', { target_person_id: target })
    expect(failed.status).toBe(502)
  })

  it('preserves replay responses and validates operation responses', async () => {
    const { base, cookie, csrf } = await context()
    const body = { data: { operation_id: '00000000-0000-4000-8000-000000000009', normalizer_version: 2 } }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status: 200 })))
    const replay = await request(base, cookie, csrf, 'merge', { target_person_id: target })
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual(body)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })))
    expect((await request(base, cookie, csrf, 'merge', { target_person_id: target })).status).toBe(502)
  })
})
