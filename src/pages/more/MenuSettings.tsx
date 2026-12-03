import { useState, useEffect, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  User, Bell, ShieldCheck, BookOpen, BookMarked, Zap, GraduationCap,
  LogOut, LogIn, CheckCircle2, ChevronRight, Save, Loader2
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import {
  getExamDate,
  setExamDate,
  getDesiredRetention,
  setDesiredRetention,
} from '../../lib/fsrsScheduler'
import {
  getIeltsDailyTarget,
  setIeltsDailyTarget,
  getIeltsNotifEnabled,
  setIeltsNotifEnabled,
  getIeltsNotifTime,
  setIeltsNotifTime,
} from '../../lib/ieltsSettings'
import Logo from '../../components/Logo'

export default function MenuSettings() {
  const { user, profile, isAdmin, signOut, refreshProfile } = useAuth()

  const [displayName, setDisplayName] = useState('')
  const [dailyGoal, setDailyGoal] = useState<5 | 10 | 20>(10)
  const [difficulty, setDifficulty] = useState<'basic' | 'bcs' | 'advanced'>('bcs')
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState(false)
  const [guessFirst, setGuessFirst] = useState<boolean>(() =>
    typeof window !== 'undefined' ? localStorage.getItem('englipro_guess_first') !== 'false' : true
  )
  const [examDateVal, setExamDateVal] = useState<string>(() => getExamDate())
  const [retentionVal, setRetentionVal] = useState<number>(() => getDesiredRetention())
  const [ieltsTarget, setIeltsTargetState] = useState<number>(() => getIeltsDailyTarget())
  const [ieltsNotifOn, setIeltsNotifOnState] = useState<boolean>(() => getIeltsNotifEnabled())
  const [ieltsNotifTime, setIeltsNotifTimeState] = useState<string>(() => getIeltsNotifTime())

  // Browser notification state
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  )

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name || '')
      setDailyGoal(profile.daily_goal || 10)
      setDifficulty(profile.difficulty || 'bcs')
    }
  }, [profile])

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    setSaving(true)
    setSavedMsg(false)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          display_name: displayName.trim() || null,
          daily_goal: dailyGoal,
          difficulty,
        })
        .eq('id', user.id)

      if (error) throw error
      await refreshProfile()
      setSavedMsg(true)
      setTimeout(() => setSavedMsg(false), 3000)
    } catch (err) {
      console.error('Error saving profile settings:', err)
    } finally {
      setSaving(false)
    }
  }

  const handleRequestNotif = async () => {
    if (!('Notification' in window)) return
    const result = await Notification.requestPermission()
    setNotifPermission(result)
    if (result === 'granted') {
      new Notification('EngliPro নোটিফিকেশন চালু হয়েছে!', {
        body: 'প্রতিদিনের শব্দ ও নতুন সম্পাদকীয়র রিমাইন্ডার এখানে পাবেন।',
        icon: '/logo.svg',
      })
    }
  }

  const sendTestNotification = () => {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('EngliPro দৈনিক রিমাইন্ডার', {
        body: 'আজকের ইংরেজি সম্পাদকীয় ও নতুন শব্দগুলো দেখে নিন!',
        icon: '/logo.svg',
      })
    }
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-5 space-y-5 animate-fade-in font-ui">
      <header className="md:hidden flex items-center justify-between pb-2 border-b border-slate-200">
        <Logo className="h-9 w-auto" />
        <span className="text-xs font-bold text-slate-500">মেনু ও সেটিংস</span>
      </header>

      {/* Profile Header Card */}
      <div className="card-plain flex items-center justify-between gap-3">
        {user ? (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-[#0A5C46] text-white flex items-center justify-center font-display text-xl font-black shrink-0">
                {(profile?.display_name || user.email || 'U').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="font-display text-lg font-bold text-[#0B2A22] truncate">
                  {profile?.display_name || user.email?.split('@')[0]}
                </p>
                <p className="text-xs text-slate-500 truncate">{user.email}</p>
              </div>
            </div>
            {isAdmin && (
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                Admin
              </span>
            )}
          </>
        ) : (
          <div className="flex items-center justify-between w-full gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                <User size={22} />
              </div>
              <div>
                <p className="font-bold text-sm text-[#0B2A22]">অতিথি ব্যবহারকারী</p>
                <p className="text-xs text-slate-500">অগ্রগতি সেভ রাখতে লগইন করুন</p>
              </div>
            </div>
            <Link to="/login" className="btn-primary text-xs py-2 px-4">
              <LogIn size={14} />
              <span>লগইন</span>
            </Link>
          </div>
        )}
      </div>

      {/* Admin Shortcut */}
      {isAdmin && (
        <Link
          to="/admin"
          className="card-pastel-green flex items-center justify-between gap-3 hover:shadow-md transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#0A5C46] text-white">
              <ShieldCheck size={20} />
            </div>
            <div>
              <p className="font-bold text-sm text-[#0B2A22]">অ্যাডমিন প্যানেল (Admin Panel)</p>
              <p className="text-xs text-slate-600">আর্টিকেল, AI ইম্পোর্টার, CSV শব্দ ব্যাংক ও Word of the Day</p>
            </div>
          </div>
          <ChevronRight size={18} className="text-[#0A5C46]" />
        </Link>
      )}

      {/* Study Preferences (if logged in) */}
      {user && (
        <form onSubmit={handleSaveSettings} className="card-plain space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0B2A22]">
            পড়াশোনার সেটিংস (Study Preferences)
          </h2>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-600">আপনার নাম (Display Name)</label>
            <input
              type="text"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="আপনার নাম লিখুন..."
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white text-sm focus:outline-none focus:border-[#0A5C46]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-600">
              দৈনিক নতুন শব্দ লক্ষ্য (Daily Word Goal)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([5, 10, 20] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDailyGoal(val)}
                  className={`py-2.5 rounded-xl border text-xs font-bold transition-all ${
                    dailyGoal === val
                      ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                      : 'bg-white text-slate-700 border-[#E8E3DA] hover:border-slate-300'
                  }`}
                >
                  {val}টি শব্দ
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-600">পছন্দের লেভেল (Level)</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'basic',    label: 'Easy / Basic' },
                  { id: 'bcs',      label: 'BCS' },
                  { id: 'advanced', label: 'Advanced' },
                ] as const
              ).map(lvl => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setDifficulty(lvl.id)}
                  className={`py-2.5 rounded-xl border text-xs font-bold transition-all ${
                    difficulty === lvl.id
                      ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                      : 'bg-white text-slate-700 border-[#E8E3DA] hover:border-slate-300'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Guess-First Gloss Toggle */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#FAF9F5] border border-[#EAE6DC]">
            <div>
              <p className="text-xs font-bold text-[#11231D]">আগে অনুমান, তারপর অর্থ (Guess-First)</p>
              <p className="text-[11px] text-slate-500">রিডারে শব্দে ট্যাপ করলে আগে ৩টা বাংলা অপশন দেখাবে</p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !guessFirst
                setGuessFirst(next)
                localStorage.setItem('englipro_guess_first', String(next))
              }}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                guessFirst ? 'bg-[#08543F]' : 'bg-slate-300'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  guessFirst ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Exam-Deadline FSRS Scheduling */}
          <div className="p-3.5 rounded-2xl bg-[#FAF9F5] border border-[#EAE6DC] space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#11231D]">
                পরীক্ষার তারিখ (Exam-Deadline Mode · ঐচ্ছিক)
              </label>
              <p className="text-[11px] text-slate-500">
                BCS বা Bank পরীক্ষার তারিখ দিলে তার আগেই সব রিভিশন শেষ করার শিডিউল হবে
              </p>
              <input
                type="date"
                value={examDateVal}
                onChange={e => {
                  setExamDateVal(e.target.value)
                  setExamDate(e.target.value)
                }}
                className="w-full p-2.5 rounded-xl border border-[#EAE6DC] bg-white text-xs font-semibold text-[#11231D] focus:outline-none focus:border-[#08543F]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#11231D]">রিভিশন লক্ষ্য (FSRS Retention)</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { val: 0.85, label: '85% · হালকা রিডিং' },
                  { val: 0.9, label: '90% · Exam Ready' },
                ].map(p => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => {
                      setRetentionVal(p.val)
                      setDesiredRetention(p.val)
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                      retentionVal === p.val
                        ? 'bg-[#08543F] text-white border-[#08543F]'
                        : 'bg-white text-slate-700 border-[#EAE6DC]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {savedMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#0A5C46] flex items-center gap-1.5">
              <CheckCircle2 size={15} />
              <span>সেটিংস সফলভাবে সংরক্ষিত হয়েছে!</span>
            </div>
          )}

          <button type="submit" disabled={saving} className="btn-primary w-full text-xs py-2.5">
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span>{saving ? 'সেভ হচ্ছে...' : 'পরিবর্তন সেভ করুন'}</span>
          </button>
        </form>
      )}

      {/* Browser Notification Permission Card */}
      <div className="card-plain space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell size={18} className="text-[#0A5C46]" />
            <h2 className="font-display text-base font-bold text-[#0B2A22]">
              রিমাইন্ডার নোটিফিকেশন
            </h2>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
            {notifPermission === 'granted'
              ? 'চালু আছে'
              : notifPermission === 'denied'
              ? 'ব্লক করা'
              : notifPermission === 'unsupported'
              ? 'সমর্থিত নয়'
              : 'চালু নেই'}
          </span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          ব্রাউজারে অনুমতি দিলে প্রতিদিনের শব্দ ও নতুন সম্পাদকীয়র রিমাইন্ডার নোটিফিকেশন দেখতে পাবেন।
        </p>

        {notifPermission === 'default' && (
          <button onClick={handleRequestNotif} className="btn-secondary w-full text-xs py-2.5 border-emerald-300 text-[#0A5C46]">
            নোটিফিকেশন অনুমতি দিন (Enable Notifications)
          </button>
        )}

        {notifPermission === 'granted' && (
          <button onClick={sendTestNotification} className="btn-secondary w-full text-xs py-2.5">
            টেস্ট নোটিফিকেশন পাঠান
          </button>
        )}

        {/* IELTS Daily Word Target & Notification Time */}
        <div className="pt-3 border-t border-[#EAE6DC] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-[#11231D]">IELTS দৈনিক টার্গেট ও সময়</span>
            <button
              type="button"
              onClick={async () => {
                if (!ieltsNotifOn && 'Notification' in window && Notification.permission !== 'granted') {
                  const res = await Notification.requestPermission()
                  setNotifPermission(res)
                  if (res !== 'granted') return
                }
                const next = !ieltsNotifOn
                setIeltsNotifOnState(next)
                setIeltsNotifEnabled(next)
              }}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                ieltsNotifOn ? 'bg-[#08543F]' : 'bg-slate-300'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  ieltsNotifOn ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {[5, 10, 15, 20, 30].map(n => (
              <button
                key={n}
                type="button"
                onClick={() => {
                  setIeltsTargetState(n)
                  setIeltsDailyTarget(n)
                }}
                className={`py-1.5 rounded-xl text-xs font-extrabold border ${
                  ieltsTarget === n
                    ? 'bg-[#08543F] text-white border-[#08543F]'
                    : 'bg-[#FAF9F5] text-[#11231D] border-[#EAE6DC]'
                }`}
              >
                {n}টি
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="text-xs font-bold text-slate-600">রিমাইন্ডার সময়:</label>
            <input
              type="time"
              value={ieltsNotifTime}
              onChange={e => {
                setIeltsNotifTimeState(e.target.value)
                setIeltsNotifTime(e.target.value)
              }}
              className="px-3 py-1.5 rounded-xl border border-[#EAE6DC] bg-white text-xs font-bold text-[#11231D]"
            />
          </div>
        </div>
      </div>

      {/* Quick Navigation Links */}
      <div className="card-plain !p-0 divide-y divide-slate-100 overflow-hidden">
        {[
          { to: '/ielts',       icon: GraduationCap, label: 'IELTS ভোকাবুলারি সেগমেন্ট (Daily Target)' },
          { to: '/barrons-800', icon: GraduationCap, label: "Barron's 800 High Frequency Word" },
          { to: '/articles',    icon: BookOpen,      label: 'পাঠাগার পোর্টাল (Newspaper, Stories, Journals)' },
          { to: '/daily-words', icon: Zap,           label: 'দৈনিক শব্দ ও ফ্ল্যাশকার্ড (Daily Words)' },
          { to: '/words',       icon: BookMarked,    label: 'আমার সংরক্ষিত শব্দ (My Words)' },
        ].map(item => {
          const Icon = item.icon
          return (
            <Link
              key={item.to}
              to={item.to}
              className="flex items-center justify-between px-5 py-3.5 hover:bg-emerald-50/40 transition-colors text-xs font-bold text-[#0B2A22]"
            >
              <span className="flex items-center gap-2.5">
                <Icon size={16} className="text-[#0A5C46]" />
                <span>{item.label}</span>
              </span>
              <ChevronRight size={15} className="text-slate-400" />
            </Link>
          )
        })}
      </div>

      {/* Sign Out */}
      {user && (
        <button
          onClick={() => signOut()}
          className="w-full py-3 rounded-2xl border border-red-200 bg-white text-red-600 hover:bg-red-50 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut size={15} />
          <span>লগআউট করুন (Sign Out)</span>
        </button>
      )}
    </div>
  )
}
