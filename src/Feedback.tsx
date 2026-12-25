import type { ReactNode } from 'react'
import type { Resource } from './useResource'

export function Skeleton({ label = 'Loading...', variant = 'rows' }: { label?: string; variant?: 'rows' | 'chart' | 'profile' }) {
  return <div role="status" className={`skeleton skeleton-${variant}`}>
    <span className="sr-only">{label}</span>
    <div aria-hidden="true">{Array.from({ length: variant === 'rows' ? 4 : 3 }, (_, index) => <span key={index} />)}</div>
  </div>
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><span className="empty-mark" aria-hidden="true">—</span><p>{title}</p>{children && <div className="muted">{children}</div>}</div>
}

export function Result<T>({ result, retry, children, loading }: {
  result: Resource<T>; retry: () => void; children: (data: T) => ReactNode; loading?: ReactNode
}) {
  if (result.status === 'loading') return loading ?? <Skeleton />
  if (result.status === 'error') return <div role="alert"><p>{result.message}</p><button onClick={retry}>Retry</button></div>
  return children(result.data)
}
