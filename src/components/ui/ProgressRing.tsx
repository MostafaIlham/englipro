import type { ReactNode } from 'react'

export interface ProgressRingProps {
  value: number
  max: number
  size?: number
  strokeWidth?: number
  trackClassName?: string
  progressClassName?: string
  children?: ReactNode
}

/**
 * Lightweight SVG circular progress ring supporting smooth stroke animation
 * and optional centered overlay content.
 */
export function ProgressRing({
  value,
  max,
  size = 64,
  strokeWidth = 6,
  trackClassName = 'text-surface-2',
  progressClassName = 'text-brand',
  children,
}: ProgressRingProps) {
  const radius = Math.max(0, (size - strokeWidth) / 2)
  const circumference = 2 * Math.PI * radius
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  const strokeDashoffset = circumference * (1 - ratio)

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className={trackClassName}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className={`transition-[stroke-dashoffset] duration-600 ${progressClassName}`}
        />
      </svg>
      {children !== undefined && (
        <div className="absolute inset-0 flex items-center justify-center">
          {children}
        </div>
      )}
    </div>
  )
}

export default ProgressRing
