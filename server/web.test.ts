import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import type { IncomingMessage, Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { finishApp, serveWeb } from './app.ts'

const script = 'console.log("uatu")'
let directory: string
let server: Server
let port: number

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'uatu-web-'))
  const assets = join(directory, 'assets')
  await mkdir(assets)
  await writeFile(join(directory, 'index.html'), '<!doctype html><title>Uatu</title>')
  await writeFile(join(assets, 'app-hash.js'), script)
  await writeFile(join(assets, 'app-hash.js.br'), brotliCompressSync(script))
  await writeFile(join(assets, 'app-hash.js.gz'), gzipSync(script))
  await writeFile(join(assets, 'plain-hash.js'), script)
  const app = express()
  serveWeb(app, directory)
  finishApp(app)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing listener')
  port = address.port
})
afterAll(async () => {
  await new Promise(done => server.close(done))
  await rm(directory, { recursive: true })
})

// fetch decodes responses transparently, so use a raw request to check the encoding.
async function request(path: string, headers: Record<string, string> = {}) {
  const [response] = await once(get({ host: '127.0.0.1', port, path, headers, agent: false }), 'response') as [IncomingMessage]
  const chunks: Buffer[] = []
  for await (const chunk of response) chunks.push(chunk)
  return { status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }
}

describe('web assets', () => {
  it.each([
    ['gzip, deflate, br', 'br', brotliDecompressSync],
    ['gzip', 'gzip', gunzipSync],
    ['br;q=0, gzip', 'gzip', gunzipSync],
  ])('serves precompressed assets for %s', async (accepted, encoding, decode) => {
    const response = await request('/assets/app-hash.js', { 'Accept-Encoding': accepted })
    expect(response.status).toBe(200)
    expect(response.headers['content-encoding']).toBe(encoding)
    expect(response.headers['content-type']).toContain('text/javascript')
    expect(response.headers.vary).toContain('Accept-Encoding')
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(decode(response.body).toString()).toBe(script)
  })
  it('serves the original when compression is unsupported or unavailable', async () => {
    for (const [path, headers] of [['/assets/app-hash.js', {}], ['/assets/plain-hash.js', { 'Accept-Encoding': 'br' }]] as const) {
      const response = await request(path, headers)
      expect(response.headers['content-encoding']).toBeUndefined()
      expect(response.headers['cache-control']).toContain('immutable')
      expect(response.body.toString()).toBe(script)
    }
  })
  it('never caches missing assets or the application page as immutable', async () => {
    const missing = await request('/assets/old-hash.js', { 'Accept-Encoding': 'br' })
    expect(missing.status).toBe(404)
    expect(missing.headers['cache-control']).toBeUndefined()
    const page = await request('/projects', { Accept: 'text/html' })
    expect(page.status).toBe(200)
    expect(page.headers['cache-control']).toBe('no-cache')
  })
})
