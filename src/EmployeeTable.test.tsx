import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { peopleSchema } from './api'
import EmployeeTable from './EmployeeTable'

const person = {
  id: '00000000-0000-4000-8000-000000000001', display_name: 'Alex Rivera', created_at: '2025-01-01T00:00:00Z',
  sources: [{ source: 'github_commits', status: 'partial' as const, gap_count: 2, recorded_at: '2026-01-01T00:00:00Z' }],
  project_count: 1200,
}

it('shows source coverage and the recorded project count', () => {
  render(<EmployeeTable people={[person]} />)
  const row = screen.getByRole('row', { name: /Alex Rivera/ })
  expect(within(row).getByTitle('GitHub commits: Partial coverage; 2 gaps')).toBeVisible()
  expect(within(row).getByRole('cell', { name: '1,200' })).toHaveClass('numeric')
  expect(within(row).getByRole('link', { name: /Alex Rivera/ })).toHaveAttribute('href', `/persons/${person.id}`)
})

it('shows zero projects only when a source has been collected', () => {
  render(<EmployeeTable people={[
    { ...person, project_count: 0 },
    { ...person, id: '00000000-0000-4000-8000-000000000002', display_name: 'Sam Chen', sources: [], project_count: 0 },
  ]} />)
  expect(within(screen.getByRole('row', { name: /Alex Rivera/ })).getByRole('cell', { name: '0' })).toBeVisible()
  const uncollected = within(screen.getByRole('row', { name: /Sam Chen/ }))
  expect(uncollected.getByText('No coverage reported')).toBeVisible()
  expect(uncollected.getByRole('cell', { name: 'Not collected' })).toBeVisible()
  expect(uncollected.queryByRole('cell', { name: '0' })).not.toBeInTheDocument()
})

it('rejects a roster without the combined fields instead of assuming zero', () => {
  const page = { has_more: false }
  expect(peopleSchema.safeParse({ data: [person], page }).success).toBe(true)
  expect(peopleSchema.safeParse({ data: [{ ...person, project_count: undefined }], page }).success).toBe(false)
  expect(peopleSchema.safeParse({ data: [{ ...person, sources: undefined }], page }).success).toBe(false)
})
