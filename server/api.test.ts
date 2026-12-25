import { describe, expect, it } from 'vitest'
import { validateQuery } from './api.ts'

const person = '/persons/00000000-0000-4000-8000-000000000001'
const range = 'from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z'
describe('read-only query boundary', () => {
  it('accepts search and pagination', () => {
    expect(validateQuery('/persons', new URLSearchParams('q=Alex&limit=25&cursor=abc'))).toBeUndefined()
  })
  it('accepts a bounded activity range', () => {
    expect(validateQuery(`${person}/activity`, new URLSearchParams(`${range}&kind=commit_authored`))).toBeUndefined()
  })
  it('accepts all-history activity with pagination and optional kind', () => {
    expect(validateQuery(`${person}/activity`, new URLSearchParams('limit=25&cursor=abc'))).toBeUndefined()
    expect(validateQuery(`${person}/activity`, new URLSearchParams('kind=commit_authored'))).toBeUndefined()
  })
  it.each(['from=2026-01-01T00:00:00Z', 'to=2026-02-01T00:00:00Z'])('rejects partial activity bounds %s', query => {
    expect(validateQuery(`${person}/activity`, new URLSearchParams(query))).toBeDefined()
  })
  it.each(['q=a&q=b', 'token=x', 'limit=501', 'cursor=' + 'a'.repeat(2049)])('rejects unsafe directory query %s', query => {
    expect(validateQuery('/persons', new URLSearchParams(query))).toBeDefined()
  })
  it('accepts combined directory fields and organization project queries', () => {
    expect(validateQuery('/persons', new URLSearchParams('include=sources,project_count&limit=25'))).toBeUndefined()
    expect(validateQuery('/projects', new URLSearchParams('q=Alex&sort=events&order=asc&limit=100&cursor=abc'))).toBeUndefined()
    expect(validateQuery('/projects/contributors', new URLSearchParams({ forge: 'gitlab.com', project: 'group/' + 'a'.repeat(900), limit: '100' }))).toBeUndefined()
  })
  it.each([
    ['/persons', 'include=emails'], ['/persons', 'sort=events'],
    ['/projects', 'sort=name'], ['/projects', 'order=up'], ['/projects', 'limit=101'],
    ['/projects', `q=${'a'.repeat(101)}`], ['/projects', 'include=sources'],
    ['/projects/contributors', 'forge=github.com'], ['/projects/contributors', 'project=a/b'],
    ['/projects/contributors', 'forge=github.com&project='],
    ['/projects/contributors', `forge=github.com&project=${'a'.repeat(1001)}`],
  ])('rejects unsupported query %s?%s', (path, query) => {
    expect(validateQuery(path, new URLSearchParams(query))).toBeDefined()
  })
  it('accepts a bounded collection job query', () => {
    expect(validateQuery('/jobs', new URLSearchParams(`person_id=${person.slice(9)}&status=running&limit=100&cursor=abc`))).toBeUndefined()
  })
  it.each(['status=unknown', 'status=running&status=failed', 'person_id=not-a-uuid', 'person_id=', 'limit=101', 'q=Alex'])('rejects invalid job query %s', query => {
    expect(validateQuery('/jobs', new URLSearchParams(query))).toBeDefined()
  })
  it('accepts organization activity queries', () => {
    expect(validateQuery('/organization/activity', new URLSearchParams(`${range}&bucket=week`))).toBeUndefined()
  })
  it.each(['bucket=year', 'from=2026-01-01T00:00:00Z', 'to=2026-02-01T00:00:00Z', 'from=bad&to=2026-02-01T00:00:00Z', `${range}&bucket=week&limit=25`])('rejects invalid organization activity query %s', query => {
    expect(validateQuery('/organization/activity', new URLSearchParams(query))).toBeDefined()
  })
  it.each(['', 'from=2026-01-01', 'from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z',
    'from=2026-02-30T00:00:00Z&to=2026-03-05T00:00:00Z',
    'from=2020-01-01T00:00:00Z&to=2026-01-01T00:00:00Z'])('rejects invalid ranges %s', query => {
    expect(validateQuery(`${person}/counts`, new URLSearchParams(query))).toBeDefined()
  })
})
