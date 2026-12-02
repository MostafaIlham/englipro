import type { ReactNode } from 'react'

export interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description: string
  action?: ReactNode
}

/**
 * Minimalist warm empty-state card for Saved Words, Revision, and Weak Words screens.
 */
export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="bg-surface border border-ink/10 rounded-card p-6 text-center space-y-3 shadow-e1">
      {icon !== undefined && (
        <div className="w-11 h-11 rounded-2xl bg-brand-50 text-brand flex items-center justify-center mx-auto">
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <h3 className="text-base font-bold text-ink">{title}</h3>
        <p className="text-sm text-ink-2 leading-relaxed max-w-sm mx-auto">{description}</p>
      </div>
      {action !== undefined && <div className="pt-1 flex justify-center">{action}</div>}
    </div>
  )
}

export default EmptyState
