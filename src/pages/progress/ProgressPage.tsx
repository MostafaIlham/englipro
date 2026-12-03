import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  TrendingUp, BookMarked, CheckCircle2, Trophy, Layers,
  Loader2, LogIn, Zap, ArrowRight
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { QuizSession } from '../../types'
import Logo from '../../components/Logo'

const BOX_LABELS: Record<number, { label: string; interval: string }> = {
  1: { label: 'Box 1 (নতুন / কঠিন)',   interval: '১ দিন পর' },
  2: { label: 'Box 2 (মনে পড়ছে)',      interval: '২ দিন পর' },
  3: { label: 'Box 3 (পরিচিত)',        interval: '৪ দিন পর' },
  4: { label: 'Box 4 (ভালো আয়ত্ত)',    interval: '৮ দিন পর' },
  5: { label: 'Box 5 (স্থায়ী মুখস্থ)', interval: '১৬ দিন পর' },
}

export default function ProgressPage() {
  const { user, profile, loading: authLoading } = useAuth()

  const [loading, setLoading] = useState(true)
  const [learnedCount, setLearnedCount] = useState(0)
  const [savedCount, setSavedCount] = useState(0)
  const [dueTodayCount, setDueTodayCount] = useState(0)
  const [boxCounts, setBoxCounts] = useState<Record<number, number>>({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 })
  const [sessions, setSessions] = useState<QuizSession[]>([])

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setLoading(false)
      return
    }

    async function fetchStats() {
      setLoading(true)
      try {
        const todayStr = new Date().toISOString().split('T')[0]

        // 1. User words stats
        const { data: uWords } = await supabase
          .from('user_words')
          .select('is_seen, is_saved, leitner_box, next_review')
          .eq('user_id', user!.id)

        if (uWords) {
          let learned = 0
          let saved = 0
          let due = 0
          const boxes: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }

          uWords.forEach(w => {
            if (w.is_seen) {
              learned++
              const b = Math.min(5, Math.max(1, w.leitner_box || 1))
              boxes[b] = (boxes[b] || 0) + 1
              if (w.next_review && w.next_review <= todayStr) {
                due++
              }
            }
            if (w.is_saved) saved++
          })

          setLearnedCount(learned)
          setSavedCount(saved)
          setDueTodayCount(due)
          setBoxCounts(boxes)
        }

        // 2. Quiz sessions
        const { data: sessData } = await supabase
          .from('quiz_sessions')
          .select('*')
          .eq('user_id', user!.id)
          .order('started_at', { ascending: false })
          .limit(10)

        if (sessData) setSessions(sessData as QuizSession[])
      } catch (err) {
        console.error('Error loading progress stats:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchStats()
  }, [user, authLoading])

  const avgScore =
    sessions.length > 0
      ? Math.round(sessions.reduce((sum, s) => sum + (s.score_pct || 0), 0) / sessions.length)
      : 0

  if (!authLoading && !user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-5 space-y-6 animate-fade-in font-ui">
        <header className="md:hidden flex items-center justify-between pb-2 border-b border-slate-200">
          <Logo className="h-9 w-auto" />
        </header>

        <div className="card-plain text-center py-10 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#0A5C46] flex items-center justify-center mx-auto">
            <TrendingUp size={28} />
          </div>
          <h1 className="font-display text-2xl font-black text-[#0B2A22]">
            শিক্ষার অগ্রগতি (My Progress)
          </h1>
          <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
            আপনার শেখা শব্দ, Leitner বক্সের অগ্রগতি এবং কুইজ স্কোর দেখতে অনুগ্রহ করে লগইন করুন।
          </p>
          <Link to="/login" className="btn-primary inline-flex text-sm py-2.5 px-6">
            <LogIn size={16} />
            <span>লগইন করুন (Sign In)</span>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-5 space-y-5 animate-fade-in font-ui">
      {/* Header */}
      <header className="md:hidden flex items-center justify-between pb-2 border-b border-slate-200">
        <Logo className="h-9 w-auto" />
        <span className="pill-badge bg-amber-100 text-amber-900 border border-amber-300 font-bold">
          🔥 {profile?.streak || 0} দিন Streak
        </span>
      </header>

      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22]">
          শিক্ষার অগ্রগতি (Progress)
        </h1>
        <p className="text-xs text-slate-600 mt-1">
          আপনার শব্দভাণ্ডার, রিভিশন ও কুইজের সামগ্রিক পরিসংখ্যান।
        </p>
      </div>

      {loading ? (
        <div className="py-16 text-center">
          <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto mb-2" />
          <p className="text-xs text-slate-500">পরিসংখ্যান লোড হচ্ছে...</p>
        </div>
      ) : (
        <>
          {/* 4 Summary Metric Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#DCF69A] hover:bg-[#d4f387] rounded-[24px] p-4 space-y-1 transition-all duration-200 hover:-translate-y-1 hover:shadow-md">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#11231D]">
                <CheckCircle2 size={15} />
                <span>ভালো করে জানা (Box 5)</span>
              </div>
              <p className="font-display text-3xl font-extrabold text-[#11231D]">{boxCounts[5] || 0}</p>
              <p className="text-[11px] text-[#11231D]/75">মোট {learnedCount}টি শব্দ শেখা হয়েছে</p>
            </div>

            <div className="card-plain !p-4 !rounded-[24px] space-y-1 hover:-translate-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#08543F]">
                <BookMarked size={15} />
                <span>সংরক্ষিত শব্দ</span>
              </div>
              <p className="font-display text-3xl font-extrabold text-[#11231D]">{savedCount}</p>
              <p className="text-[11px] text-slate-500">My Words ফোল্ডার</p>
            </div>

            <div className="bg-[#FFD466] hover:bg-[#ffcb47] rounded-[24px] p-4 space-y-1 transition-all duration-200 hover:-translate-y-1 hover:shadow-md">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#11231D]">
                <Zap size={15} />
                <span>আজকের রিভিশন</span>
              </div>
              <p className="font-display text-3xl font-extrabold text-[#11231D]">{dueTodayCount}</p>
              <p className="text-[11px] text-[#11231D]/75">সপ্তাহে ১–২ দিন বিরতি মাফ</p>
            </div>

            <div className="card-plain !p-4 !rounded-[24px] space-y-1 hover:-translate-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#08543F]">
                <Trophy size={15} />
                <span>কুইজ গড় স্কোর</span>
              </div>
              <p className="font-display text-3xl font-extrabold text-[#11231D]">{avgScore}%</p>
              <p className="text-[11px] text-slate-500">মোট {sessions.length}টি কুইজ</p>
            </div>
          </div>

          {/* Leitner 5-Box Breakdown */}
          <div className="card-plain space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Layers size={16} className="text-[#0A5C46]" />
                <h2 className="font-display text-lg font-bold text-[#0B2A22]">
                  Leitner 5-Box অবস্থা
                </h2>
              </div>
              <Link to="/daily-words" className="text-xs font-bold text-[#0A5C46] hover:underline flex items-center gap-0.5">
                <span>রিভিশন দিন</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map(box => {
                const count = boxCounts[box] || 0
                const pct = learnedCount > 0 ? Math.round((count / learnedCount) * 100) : 0
                const meta = BOX_LABELS[box]
                return (
                  <div key={box} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0B2A22]">{meta.label}</span>
                      <span className="text-slate-500">
                        <strong className="text-[#0A5C46]">{count}</strong> শব্দ · {meta.interval}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Quiz History */}
          <div className="card-plain space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#0B2A22]">
                সাম্প্রতিক কুইজ ইতিহাস
              </h2>
              <Link to="/quiz" className="text-xs font-bold text-[#0A5C46] hover:underline flex items-center gap-0.5">
                <span>নতুন কুইজ</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            {sessions.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                এখনো কোনো কুইজ দেওয়া হয়নি।
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {sessions.map(s => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-[#0B2A22] capitalize">{s.quiz_type}</span>
                      <span className="text-slate-400 mx-1.5">•</span>
                      <span className="text-slate-500">
                        {s.correct}/{s.total_q} সঠিক ({new Date(s.started_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})
                      </span>
                    </div>
                    <span
                      className={`font-bold px-2.5 py-0.5 rounded-full ${
                        (s.score_pct || 0) >= 70
                          ? 'bg-emerald-50 text-[#0A5C46] border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {Math.round(s.score_pct || 0)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
