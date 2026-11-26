import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Zap, TrendingUp, ChevronRight, Volume2, BookOpen, CheckCircle2, LogIn, LogOut, User, Library } from 'lucide-react'
import Logo from '../components/Logo'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { Article, DictionaryWord } from '../types'

const TODAY = new Date().toLocaleDateString('en-GB', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
})

export default function Home() {
  const { user, profile, signOut } = useAuth()
  
  const [article, setArticle] = useState<Article | null>(null)
  const [featuredWord, setFeaturedWord] = useState<DictionaryWord | null>(null)

  useEffect(() => {
    async function loadData() {
      try {
        // 1. Fetch latest published article from live Supabase
        const { data: artData } = await supabase
          .from('articles')
          .select('*')
          .eq('is_published', true)
          .order('published_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (artData) {
          setArticle(artData as Article)
        }

        // 2. Fetch a featured word from live Supabase dictionary
        const { data: dictData } = await supabase
          .from('dictionary')
          .select('*')
          .limit(1)
          .maybeSingle()

        if (dictData) {
          setFeaturedWord(dictData as DictionaryWord)
        }
      } catch (err) {
        console.error('Error fetching live data:', err)
      }
    }

    loadData()
  }, [])

  // Browser text-to-speech
  const playPronunciation = (text: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-5 space-y-5 animate-fade-in">

      {/* ── Official Top Header ─────────────────────────────────────────── */}
      <header className="flex items-center justify-between pt-1 pb-2">
        <div className="flex items-center gap-3">
          <Logo className="h-10 w-auto" />
        </div>

        {/* User state / Auth action */}
        <div className="flex items-center gap-2">
          {user ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#0A5C46] border border-[#A7F3D0] font-ui flex items-center gap-1.5 shadow-sm">
                <User size={13} className="text-[#0A5C46]" />
                <span className="max-w-[100px] truncate">
                  {profile?.display_name || user.email?.split('@')[0]}
                </span>
              </span>
              <button
                onClick={() => signOut()}
                title="লগআউট করুন"
                className="p-1.5 rounded-lg border border-slate-200 hover:border-red-300 text-slate-500 hover:text-red-600 bg-white shadow-sm transition-colors"
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="text-xs font-semibold px-3 py-1.5 rounded-full bg-[#0A5C46] text-white hover:bg-[#084837] font-ui flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
            >
              <LogIn size={14} />
              <span>লগইন (Sign In)</span>
            </Link>
          )}
        </div>
      </header>

      {/* ── Soft Hero Pill Badges ────────────────────────────────────────── */}
      <div className="flex items-center justify-center gap-2 flex-wrap py-1">
        <span className="pill-badge bg-emerald-50 text-emerald-800 border border-emerald-200">
          <span className="w-1.5 h-1.5 rounded-full bg-[#0A5C46]"></span>
          বিসিএস ও সরকারি চাকরি প্রস্তুতি
        </span>
        <span className="pill-badge bg-blue-50 text-blue-800 border border-blue-200">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
          দৈনিক সম্পাদকীয় পত্রিকা
        </span>
        <span className="pill-badge bg-purple-50 text-purple-800 border border-purple-200">
          <span className="w-1.5 h-1.5 rounded-full bg-purple-600"></span>
          স্মার্ট শব্দভাণ্ডার
        </span>
      </div>

      {/* ── Feature 1: Today's Article (Loaded LIVE from Supabase) ────────── */}
      <div className="card-pastel-green relative overflow-hidden">
        <div className="flex items-center justify-between mb-3">
          <span className="pill-badge bg-[#0A5C46] text-white font-bold">
            আজকের বিশেষ সম্পাদকীয়
          </span>
          <span className="text-xs font-semibold text-slate-500 font-ui">
            {article?.published_at ? new Date(article.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : TODAY}
          </span>
        </div>

        <h2 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22] leading-tight">
          {article?.title || "Bangladesh's Digital Transformation & Global Competitiveness"}
        </h2>

        {article?.subtitle && (
          <p className="font-ui text-sm text-slate-600 font-medium mt-2">
            {article.subtitle}
          </p>
        )}

        <div className="flex items-center gap-2 text-xs text-slate-500 font-ui mt-3 pt-3 border-t border-emerald-200/80">
          <span className="font-medium">{article?.author || 'Academic Feature Desk'}</span>
          <span>•</span>
          <span>{article?.read_minutes || 4} মিনিট পঠন ({article?.read_minutes || 4} min read)</span>
        </div>

        <p className="font-body text-[16px] text-slate-700 mt-3 leading-relaxed">
          {article?.body_md || "In an era of rapid technological convergence, linguistic agility in English paired with analytical skills has become the cornerstone for public service and competitive examinations..."}
        </p>

        <Link
          to="/article/today"
          className="btn-primary w-full mt-5"
        >
          <span>Start Reading · পড়া শুরু করুন</span>
          <ChevronRight size={18} />
        </Link>

        {/* ── Direct Link to Reading Portal ── */}
        <div className="pt-3 border-t border-emerald-200/70 mt-4 flex items-center justify-between text-xs font-ui">
          <span className="text-slate-600 font-medium">বিগত মাসের পত্রিকা, গল্পের বই বা জার্নাল:</span>
          <Link
            to="/articles"
            className="font-bold text-[#0A5C46] hover:underline flex items-center gap-1"
          >
            <Library size={14} />
            <span>পাঠাগার পোর্টাল</span>
            <ChevronRight size={14} />
          </Link>
        </div>
      </div>

      {/* ── Feature 2: Daily Target & Progress ────────────────────────────── */}
      <div className="card-pastel-blue">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-2xl bg-[#0A5C46] text-white shadow-md shadow-emerald-700/20 shrink-0">
            <Zap size={24} strokeWidth={2.4} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#0A5C46] font-ui">
                আজকের শব্দ লক্ষ্য (Daily Vocabulary)
              </span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                {profile?.daily_goal || 10}টি শব্দ
              </span>
            </div>

            <p className="font-display text-xl font-bold text-[#0B2A22] mt-1">
              ০ / {profile?.daily_goal || 10} <span className="text-sm font-normal text-slate-600 font-ui">শব্দ শেখা হয়েছে</span>
            </p>

            <div className="progress-track mt-3">
              <div className="progress-fill" style={{ width: '0%' }} />
            </div>
          </div>
        </div>

        <button className="btn-secondary w-full mt-4 text-[#0A5C46] border-emerald-300 hover:border-[#0A5C46]">
          <BookOpen size={17} />
          <span className="font-semibold">See Today's Words · আজকের শব্দগুলো দেখুন</span>
          <ChevronRight size={16} />
        </button>
      </div>

      {/* ── Feature 3: Consistency Streak ─────────────────────────────────── */}
      <div className="card-pastel-amber flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl bg-amber-500 text-white shadow-md shadow-amber-500/20 shrink-0">
            <TrendingUp size={24} strokeWidth={2.4} />
          </div>
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 font-ui">
              ধারাবাহিকতা (Study Streak)
            </span>
            <p className="font-display text-lg sm:text-xl font-bold text-[#0B2A22] mt-0.5">
              🔥 {profile?.streak || 0} দিন <span className="text-xs font-normal text-slate-600 font-ui"> {profile?.streak ? '— দারুণ অগ্রগতি!' : '— আজ প্রথম দিন শুরু করুন!'}</span>
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <span className="pill-badge bg-amber-100 text-amber-900 border border-amber-300 font-bold">
            প্রতিদিন রিভিশন
          </span>
        </div>
      </div>

      {/* ── Feature 4: Interactive Word Card (Loaded LIVE from Supabase) ──── */}
      {featuredWord && (
        <div className="card-pastel-purple relative">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-800 font-ui">
              শব্দ কার্ড নমুনা · Tap-to-Inspect Card
            </span>
            <span className="pill-badge bg-purple-100 text-purple-900 border border-purple-300 font-bold uppercase">
              {featuredWord.difficulty} High Frequency
            </span>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-3xl font-black text-[#0B2A22] tracking-tight">
                {featuredWord.word}
              </h3>
              <p className="text-slate-500 text-sm font-ui mt-0.5 flex items-center gap-2">
                <span>{featuredWord.phonetic}</span>
                <button 
                  onClick={() => playPronunciation(featuredWord.word)}
                  title="উচ্চারণ শুনুন (Text-to-Speech)" 
                  className="p-1 rounded-lg bg-purple-100 text-purple-700 inline-flex items-center justify-center transition-colors hover:scale-105 active:scale-95"
                >
                  <Volume2 size={16} />
                </button>
              </p>
            </div>
            <span className="px-3 py-1 text-xs font-bold rounded-full bg-[#0A5C46] text-white font-ui shadow-sm">
              {featuredWord.part_of_speech}
            </span>
          </div>

          {/* Bangla Meaning Box */}
          <div className="mt-3 p-3.5 rounded-2xl bg-white border border-purple-200 shadow-sm">
            <p className="text-xs font-bold text-[#0A5C46] font-ui mb-0.5">
              বাংলা অর্থ (Bangla Meaning):
            </p>
            <p className="bn font-bold text-[#0B2A22]">
              {featuredWord.bangla_meaning}
            </p>
          </div>

          {/* Example Sentence */}
          {featuredWord.example_en && (
            <div className="mt-3.5 space-y-1">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider font-ui">
                Example Sentence (বাক্যে প্রয়োগ):
              </p>
              <p className="font-body text-[16px] text-slate-700 leading-relaxed italic border-l-3 border-[#0A5C46] pl-3">
                "{featuredWord.example_en}"
              </p>
              {featuredWord.example_bn && (
                <p className="bn-sm text-slate-600 pl-3 mt-1">
                  {featuredWord.example_bn}
                </p>
              )}
            </div>
          )}

          {/* Synonyms */}
          {featuredWord.synonyms && featuredWord.synonyms.length > 0 && (
            <div className="mt-3.5 flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-500 font-ui">Synonyms:</span>
              {featuredWord.synonyms.map(s => (
                <span 
                  key={s} 
                  className="text-xs px-2.5 py-1 rounded-full bg-white text-purple-900 font-semibold font-ui border border-purple-200"
                >
                  {s}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Soft Footer ──────────────────────────────────────────────────── */}
      <footer className="text-center py-4 text-xs text-slate-500 font-ui space-y-1">
        <p className="flex items-center justify-center gap-1 font-medium text-slate-700">
          <CheckCircle2 size={15} className="text-[#0A5C46]" />
          <span>EngliPro — আধুনিক ও সহজ উপায়ে ইংরেজি চর্চা</span>
        </p>
        <p className="text-[11px] text-slate-400">
          Newspaper Reader · Leitner Spaced Repetition · Smart Vocabulary
        </p>
      </footer>

    </div>
  )
}
