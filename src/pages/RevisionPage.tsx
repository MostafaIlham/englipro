import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, LogIn, RotateCcw } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { EmptyState } from '../components/ui/EmptyState'
import ReviewSession from '../components/vocab/ReviewSession'
import type { WordOriginType } from '../lib/wordRevisionRpc'

function parseScopeParam(raw: string | null): 'all' | WordOriginType {
  switch (raw) {
    case 'book':
    case 'newspaper':
    case 'journal':
    case 'passage':
    case 'wotd':
      return raw
    default:
      return 'all'
  }
}

export default function RevisionPage() {
  const { user, loading: authLoading } = useAuth()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()

  const scopeType = parseScopeParam(searchParams.get('scope'))
  const originId = searchParams.get('id')?.trim() || null
  const publication = searchParams.get('pub')?.trim() || null

  const handleExit = () => {
    if (location.key !== 'default' && window.history.length > 1) {
      navigate(-1)
      return
    }
    navigate('/words')
  }

  const handleBackToVault = () => {
    navigate('/words')
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center">
        <div className="w-7 h-7 rounded-full border-3 border-brand border-t-transparent animate-spin" />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-md mx-auto px-4 pt-6 pb-16 space-y-6">
          <button
            type="button"
            onClick={handleExit}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-2 hover:text-brand press"
          >
            <ArrowLeft size={16} />
            <span>ফিরে যান</span>
          </button>

          <EmptyState
            icon={<RotateCcw size={24} />}
            title="স্মার্ট শব্দ রিভিশন"
            description="আপনার সেভ করা বই ও পত্রিকার শব্দগুলো FSRS-6 পদ্ধতিতে রিভিশন করতে লগইন করুন।"
            action={
              <Link
                to="/login"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-brand text-white font-semibold text-sm py-2.5 px-6 shadow-e1 press"
              >
                <LogIn size={16} />
                <span>লগইন করুন (Sign In)</span>
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  return (
    <ReviewSession
      scopeType={scopeType}
      originId={originId}
      publication={publication}
      onExit={handleExit}
      onBackToVault={handleBackToVault}
    />
  )
}
