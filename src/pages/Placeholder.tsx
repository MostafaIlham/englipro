// Temporary placeholder for pages built in later steps.
// This file will be replaced step by step.

interface Props { title: string }

export default function Placeholder({ title }: Props) {
  return (
    <div className="max-w-lg mx-auto px-4 py-10 text-center">
      <div className="card p-10 animate-fade-in">
        <p className="section-label mb-2">Coming in a later step</p>
        <h1 className="font-display text-3xl text-ep-primary">{title}</h1>
        <p className="text-ep-muted text-sm mt-3 font-body">
          This page will be built in an upcoming step. Tap the{' '}
          <span className="text-ep-accent">Read</span> tab to see what's ready.
        </p>
      </div>
    </div>
  )
}
