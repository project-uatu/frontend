import type { z } from 'zod/mini'
import type { peopleSchema } from './api'
import { readableLabel } from './labels'
import { initials } from './identity'

export default function EmployeeTable({ people }: { people: z.infer<typeof peopleSchema>['data'] }) {
  return <div className="table-scroll"><table className="employee-table">
    <caption className="sr-only">Tracked employees; project counts reflect all recorded history, not complete account history</caption>
    <thead><tr><th>Employee</th><th>Sources</th><th className="numeric">Recorded projects</th><th>Tracked since</th></tr></thead>
    <tbody>{people.map(person => <tr key={person.id}>
      <td><a className="person-link" href={`/persons/${person.id}`}><span className="avatar" aria-hidden="true">{initials(person.display_name || '?')}</span><span><span className="person-name">{person.display_name || person.id}</span><small>View contributions</small></span></a></td>
      <td><div className="directory-sources">{person.sources.length ? person.sources.map(source => <span className="directory-source" key={source.source} title={`${readableLabel(source.source)}: ${readableLabel(source.status)}; ${source.gap_count} gaps`}><i className={`source-dot ${source.status}`} aria-hidden="true" />{readableLabel(source.source)}<span className="sr-only">: {readableLabel(source.status)}</span></span>) : <span className="muted">No coverage reported</span>}</div></td>
      <td className="numeric">{person.sources.length || person.project_count ? person.project_count.toLocaleString() : <span className="muted">Not collected</span>}</td>
      <td className="muted"><time dateTime={person.created_at}>{new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(person.created_at))}</time></td>
    </tr>)}</tbody>
  </table></div>
}
