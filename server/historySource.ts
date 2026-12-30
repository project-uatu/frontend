export function isHistorySource(job: { source: string; forge?: string }) {
  return (job.source === 'github_history' && job.forge === 'github.com')
    || (job.source === 'gitlab_history' && job.forge === 'gitlab.com')
    || (job.source === 'forgejo_history' && job.forge === 'codeberg.org')
}
