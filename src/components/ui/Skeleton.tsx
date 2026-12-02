export interface SkeletonProps {
  className?: string
}

/**
 * Warm editorial pulsing placeholder block matching surface-2 tokens.
 */
export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`bg-surface-2 animate-pulse rounded-xl ${className}`.trim()}
    />
  )
}

export default Skeleton
