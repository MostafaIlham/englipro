import { useState, useEffect, type ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Upload, FileSpreadsheet, Calendar, Sparkles,
  CheckCircle2, AlertCircle, Loader2, ShieldAlert, Search, FileText, BookOpen, Eye, Wand2
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { DictionaryWord, WordOfTheDay } from '../../types'
import Logo from '../../components/Logo'
import AdminArticlesTab from './AdminArticlesTab'
import AdminBookTab from './AdminBookTab'
import AdminBookStudioTab from './AdminBookStudioTab'
import AdminGlossaryTab from './AdminGlossaryTab'

type AdminTab = 'csv' | 'wotd' | 'articles' | 'books' | 'book-studio' | 'glossary'

interface ParsedCsvWord {
  word: string
  word_root: string | null
  phonetic: string | null
  part_of_speech: string | null
  difficulty: 'basic' | 'bcs' | 'advanced'
  bangla_meaning: string
  synonyms: string[] | null
  antonyms: string[] | null
  example_en: string | null
  example_bn: string | null
  topic: string | null
}

const SAMPLE_CSV = `word,word_root,phonetic,part_of_speech,difficulty,bangla_meaning,synonyms,antonyms,example_en,example_bn,topic
resilient,resilient,/rɪˈzɪl.jənt/,adjective,bcs,স্থিতিস্থাপক বা ঘাতসহ,adaptable|tough|hardy,fragile|weak,A resilient economy recovers quickly from shocks.,একটি ঘাতসহ অর্থনীতি ধাক্কা থেকে দ্রুত ঘুরে দাঁড়ায়।,economy
lucid,lucid,/ˈluː.sɪd/,adjective,basic,সুস্পষ্ট ও প্রাঞ্জল,clear|transparent|coherent,obscure|vague,Write lucid answers in the BCS written exam.,বিসিএস লিখিত পরীক্ষায় সুস্পষ্ট উত্তর লিখুন।,writing`

/** Simple RFC-4180 compatible CSV line parser */
function parseCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

function parseWordBankCsv(raw: string): { rows: ParsedCsvWord[]; errors: string[] } {
  const lines = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0)

  if (lines.length < 2) {
    return { rows: [], errors: ['CSV-তে কমপক্ষে হেডার এবং ১টি শব্দের সারি থাকতে হবে।'] }
  }

  const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase())
  const idx = (name: string) => headers.indexOf(name)

  if (idx('word') === -1 || idx('bangla_meaning') === -1) {
    return { rows: [], errors: ['অবশ্যই "word" এবং "bangla_meaning" কলাম থাকতে হবে।'] }
  }

  const rows: ParsedCsvWord[] = []
  const errors: string[] = []

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i])
    const get = (name: string) => {
      const colIdx = idx(name)
      return colIdx >= 0 && cols[colIdx] ? cols[colIdx].trim() : ''
    }

    const word = get('word').toLowerCase()
    const banglaMeaning = get('bangla_meaning')
    if (!word || !banglaMeaning) {
      errors.push(`সারি ${i + 1}: "word" বা "bangla_meaning" খালি আছে।`)
      continue
    }

    const rawDiff = get('difficulty').toLowerCase()
    const difficulty: 'basic' | 'bcs' | 'advanced' =
      rawDiff === 'basic' || rawDiff === 'easy'
        ? 'basic'
        : rawDiff === 'advanced'
        ? 'advanced'
        : 'bcs'

    const splitList = (val: string) =>
      val ? val.split(/[|;]/).map(s => s.trim()).filter(Boolean) : null

    rows.push({
      word,
      word_root: get('word_root').toLowerCase() || word,
      phonetic: get('phonetic') || null,
      part_of_speech: get('part_of_speech') || 'word',
      difficulty,
      bangla_meaning: banglaMeaning,
      synonyms: splitList(get('synonyms')),
      antonyms: splitList(get('antonyms')),
      example_en: get('example_en') || null,
      example_bn: get('example_bn') || null,
      topic: get('topic') || null,
    })
  }

  return { rows, errors }
}

export default function AdminPanel() {
  const { user, isRealAdmin, setViewerMode, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<AdminTab>('csv')

  // CSV Import State
  const [csvText, setCsvText] = useState('')
  const [parsedRows, setParsedRows] = useState<ParsedCsvWord[]>([])
  const [parseErrors, setParseErrors] = useState<string[]>([])
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<{ ok: boolean; msg: string } | null>(null)

  // Word of the Day State
  const [wotdDate, setWotdDate] = useState(() => new Date().toISOString().split('T')[0])
  const [wordSearch, setWordSearch] = useState('')
  const [wordResults, setWordResults] = useState<DictionaryWord[]>([])
  const [selectedWord, setSelectedWord] = useState<DictionaryWord | null>(null)
  const [wotdNote, setWotdNote] = useState('')
  const [savingWotd, setSavingWotd] = useState(false)
  const [wotdMsg, setWotdMsg] = useState<{ ok: boolean; msg: string } | null>(null)
  const [recentWotds, setRecentWotds] = useState<WordOfTheDay[]>([])

  useEffect(() => {
    if (!csvText.trim()) {
      setParsedRows([])
      setParseErrors([])
      return
    }
    const { rows, errors } = parseWordBankCsv(csvText)
    setParsedRows(rows)
    setParseErrors(errors)
  }, [csvText])

  // Load recent Word of the Day entries
  const fetchRecentWotds = async () => {
    const { data } = await supabase
      .from('word_of_the_day')
      .select('*, word:dictionary(*)')
      .order('wotd_date', { ascending: false })
      .limit(7)

    if (data) {
      const normalized = (data as any[]).map(r => ({
        ...r,
        word: Array.isArray(r.word) ? r.word[0] : r.word,
      })) as WordOfTheDay[]
      setRecentWotds(normalized)
    }
  }

  useEffect(() => {
    if (isRealAdmin) {
      fetchRecentWotds()
    }
  }, [isRealAdmin])

  // Search dictionary words for WOTD picker
  useEffect(() => {
    if (!isRealAdmin) return
    const timer = setTimeout(async () => {
      let query = supabase.from('dictionary').select('*').order('word', { ascending: true }).limit(8)
      if (wordSearch.trim()) {
        query = query.ilike('word', `%${wordSearch.trim()}%`)
      }
      const { data } = await query
      if (data) setWordResults(data as DictionaryWord[])
    }, 200)
    return () => clearTimeout(timer)
  }, [wordSearch, isRealAdmin])

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      setCsvText(String(ev.target?.result || ''))
      setImportResult(null)
    }
    reader.readAsText(file)
  }

  const handleImportCsv = async () => {
    if (parsedRows.length === 0) return
    setImporting(true)
    setImportResult(null)
    try {
      const { error } = await supabase
        .from('dictionary')
        .upsert(parsedRows, { onConflict: 'word' })

      if (error) throw error
      setImportResult({
        ok: true,
        msg: `সফলভাবে ${parsedRows.length}টি শব্দ ওয়ার্ড ব্যাংকে ইমপোর্ট হয়েছে!`,
      })
      setCsvText('')
      setParsedRows([])
    } catch (err: any) {
      console.error('CSV import error:', err)
      setImportResult({
        ok: false,
        msg: err?.message || 'ইমপোর্ট ব্যর্থ হয়েছে। আপনার অ্যাডমিন পারমিশন যাচাই করুন।',
      })
    } finally {
      setImporting(false)
    }
  }

  const handleSaveWotd = async () => {
    if (!selectedWord || !user) return
    setSavingWotd(true)
    setWotdMsg(null)
    try {
      const { error } = await supabase
        .from('word_of_the_day')
        .upsert(
          {
            wotd_date: wotdDate,
            word_id: selectedWord.id,
            note: wotdNote.trim() || null,
            created_by: user.id,
          },
          { onConflict: 'wotd_date' }
        )

      if (error) throw error
      setWotdMsg({
        ok: true,
        msg: `${wotdDate} তারিখের জন্য "${selectedWord.word}" Word of the Day হিসেবে সেভ হয়েছে!`,
      })
      fetchRecentWotds()
    } catch (err: any) {
      console.error('Save WOTD error:', err)
      setWotdMsg({ ok: false, msg: err?.message || 'সেভ করা যায়নি।' })
    } finally {
      setSavingWotd(false)
    }
  }

  if (authLoading) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto" />
      </div>
    )
  }

  if (!user || !isRealAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-10 space-y-5 font-ui">
        <div className="card-plain text-center py-10 space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
            <ShieldAlert size={28} />
          </div>
          <h1 className="font-display text-2xl font-black text-[#0B2A22]">
            অ্যাডমিন অ্যাক্সেস প্রয়োজন
          </h1>
          <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
            এই পেজটি শুধুমাত্র EngliPro অ্যাডমিনদের জন্য সংরক্ষিত।
          </p>
          <Link to="/" className="btn-primary inline-flex text-xs py-2.5 px-5">
            হোম পেজে ফিরুন
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-5 space-y-5 animate-fade-in font-ui">
      {/* Top Bar */}
      <header className="flex items-center justify-between pb-2 border-b border-slate-200">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0A5C46]">
          <ArrowLeft size={16} />
          <span>হোম</span>
        </Link>
        <Logo className="h-8 w-auto" />
      </header>

      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22]">
            অ্যাডমিন প্যানেল (Admin)
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            ওয়ার্ড ব্যাংকে CSV ইমপোর্ট করুন এবং প্রতিদিনের "Word of the Day" নির্ধারণ করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setViewerMode(true)
            navigate('/')
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#C6F36B] hover:bg-[#b8ea55] text-[#11231D] text-xs font-extrabold shadow-sm transition-colors shrink-0"
        >
          <Eye size={14} />
          <span>Viewer Mode (ইউজার ভিউ)</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 bg-white p-1.5 rounded-2xl border border-[#E8E3DA] shadow-sm text-xs font-bold">
        <button
          onClick={() => setActiveTab('articles')}
          className={`py-2.5 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
            activeTab === 'articles' ? 'bg-[#08543F] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileText size={14} />
          <span>Articles</span>
        </button>
        <button
          onClick={() => setActiveTab('books')}
          className={`py-2.5 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all ${
            activeTab === 'books' ? 'bg-[#08543F] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <BookOpen size={14} />
          <span>Books</span>
        </button>
        <button
          onClick={() => setActiveTab('book-studio')}
          className={`py-2.5 px-1.5 rounded-xl flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
            activeTab === 'book-studio' ? 'bg-[#08543F] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Wand2 size={14} />
          <span>Book Studio</span>
        </button>
        <button
          onClick={() => setActiveTab('csv')}
          className={`py-2.5 px-2 rounded-xl flex items-center justify-center gap-1 transition-all ${
            activeTab === 'csv' ? 'bg-[#08543F] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileSpreadsheet size={14} />
          <span>CSV</span>
        </button>
        <button
          onClick={() => setActiveTab('wotd')}
          className={`py-2.5 px-2 rounded-xl flex items-center justify-center gap-1 transition-all ${
            activeTab === 'wotd' ? 'bg-[#08543F] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Sparkles size={14} />
          <span>WOTD</span>
        </button>
        <button
          onClick={() => setActiveTab('glossary')}
          className={`py-2.5 px-2 rounded-xl flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
            activeTab === 'glossary' ? 'bg-[#08543F] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Sparkles size={14} />
          <span>Glossary</span>
        </button>
      </div>

      {/* ── TAB 0: Articles & AI Importer ──────────────────────────────── */}
      {activeTab === 'articles' && <AdminArticlesTab />}

      {/* ── TAB 0B: Books Auto-Chapter Uploader ────────────────────────── */}
      {activeTab === 'books' && <AdminBookTab />}

      {/* ── TAB 0C: Book Studio OCR Pipeline ───────────────────────────── */}
      {activeTab === 'book-studio' && <AdminBookStudioTab />}

      {/* ── TAB 0D: Batch Context Glossary Generator ───────────────────── */}
      {activeTab === 'glossary' && <AdminGlossaryTab />}

      {/* ── TAB 1: CSV Import ──────────────────────────────────────────── */}
      {activeTab === 'csv' && (
        <div className="space-y-4">
          <div className="card-plain space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#0B2A22]">
                CSV ফাইল আপলোড বা পেস্ট করুন
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = 'englipro_word_bank_template.csv'
                    a.click()
                    URL.revokeObjectURL(url)
                  }}
                  className="text-xs font-bold text-slate-600 hover:text-[#0A5C46] hover:underline"
                >
                  টেমপ্লেট ডাউনলোড
                </button>
                <button
                  type="button"
                  onClick={() => setCsvText(SAMPLE_CSV)}
                  className="text-xs font-bold text-[#0A5C46] hover:underline"
                >
                  স্যাম্পল লোড
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              কলামসমূহ: <code className="bg-slate-100 px-1 py-0.5 rounded">word, word_root, phonetic, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, example_bn, topic</code>
              <br />
              (<code className="bg-slate-100 px-1 rounded">synonyms</code> ও <code className="bg-slate-100 px-1 rounded">antonyms</code>-এ একাধিক শব্দ <code className="bg-slate-100 px-1 rounded">|</code> দিয়ে আলাদা করুন; <code className="bg-slate-100 px-1 rounded">difficulty</code> হবে <code className="bg-slate-100 px-1 rounded">basic</code> / <code className="bg-slate-100 px-1 rounded">bcs</code> / <code className="bg-slate-100 px-1 rounded">advanced</code>)
            </p>

            <label className="flex items-center justify-center gap-2 p-4 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50 cursor-pointer transition-colors text-xs font-bold text-[#0A5C46]">
              <Upload size={17} />
              <span>কম্পিউটার থেকে .CSV ফাইল সিলেক্ট করুন</span>
              <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
            </label>

            <textarea
              rows={6}
              value={csvText}
              onChange={e => {
                setCsvText(e.target.value)
                setImportResult(null)
              }}
              placeholder="অথবা সরাসরি এখানে CSV টেক্সট পেস্ট করুন..."
              className="w-full p-3 rounded-2xl border border-[#E8E3DA] bg-white text-xs font-mono text-slate-800 focus:outline-none focus:border-[#0A5C46]"
            />

            {parseErrors.length > 0 && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-1">
                {parseErrors.map((err, i) => (
                  <p key={i} className="flex items-center gap-1.5">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>{err}</span>
                  </p>
                ))}
              </div>
            )}

            {importResult && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  importResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-[#0A5C46]'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {importResult.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                <span>{importResult.msg}</span>
              </div>
            )}

            {parsedRows.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0B2A22]">
                    প্রিভিউ ({parsedRows.length}টি শব্দ পাওয়া গেছে)
                  </span>
                </div>
                <div className="max-h-56 overflow-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Word</th>
                        <th className="p-2.5">Level</th>
                        <th className="p-2.5">Bangla Meaning</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.slice(0, 20).map((r, i) => (
                        <tr key={i}>
                          <td className="p-2.5 font-bold text-[#0B2A22]">{r.word}</td>
                          <td className="p-2.5 uppercase text-[10px] font-bold text-slate-500">{r.difficulty}</td>
                          <td className="p-2.5 text-slate-700">{r.bangla_meaning}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  onClick={handleImportCsv}
                  disabled={importing}
                  className="btn-primary w-full text-sm py-2.5"
                >
                  <Upload size={16} />
                  <span>{importing ? 'ইমপোর্ট হচ্ছে...' : `${parsedRows.length}টি শব্দ ওয়ার্ড ব্যাংকে সেভ করুন`}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 2: Word of the Day Picker ──────────────────────────────── */}
      {activeTab === 'wotd' && (
        <div className="space-y-4">
          <div className="card-plain space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0B2A22]">
              তারিখ অনুযায়ী Word of the Day নির্ধারণ করুন
            </h2>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                <Calendar size={14} className="text-[#0A5C46]" />
                <span>তারিখ (Date)</span>
              </label>
              <input
                type="date"
                value={wotdDate}
                onChange={e => setWotdDate(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0A5C46]"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-600">শব্দ খুঁজুন ও সিলেক্ট করুন:</label>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={wordSearch}
                  onChange={e => setWordSearch(e.target.value)}
                  placeholder="ইংরেজি শব্দ লিখুন..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E8E3DA] bg-white text-sm focus:outline-none focus:border-[#0A5C46]"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {wordResults.map(w => {
                  const isSel = selectedWord?.id === w.id
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setSelectedWord(w)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        isSel
                          ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                          : 'bg-slate-50 text-[#0B2A22] border-slate-200 hover:border-[#0A5C46]'
                      }`}
                    >
                      <p className="font-bold text-xs truncate">{w.word}</p>
                      <p className={`text-[10px] truncate ${isSel ? 'text-emerald-100' : 'text-slate-500'}`}>
                        {w.bangla_meaning}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>

            {selectedWord && (
              <div className="p-3 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0] space-y-2">
                <p className="text-xs font-bold text-[#0A5C46]">
                  নির্বাচিত: {selectedWord.word} — {selectedWord.bangla_meaning}
                </p>
                <input
                  type="text"
                  value={wotdNote}
                  onChange={e => setWotdNote(e.target.value)}
                  placeholder="ঐচ্ছিক টিপস বা নোট (যেমন: ৪৫তম বিসিএস-এ এসেছিল)..."
                  className="w-full p-2 rounded-xl border border-emerald-200 bg-white text-xs focus:outline-none focus:border-[#0A5C46]"
                />
                <button
                  onClick={handleSaveWotd}
                  disabled={savingWotd}
                  className="btn-primary w-full text-xs py-2.5"
                >
                  {savingWotd ? 'সেভ হচ্ছে...' : `${wotdDate} তারিখের Word of the Day সেভ করুন`}
                </button>
              </div>
            )}

            {wotdMsg && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  wotdMsg.ok
                    ? 'bg-emerald-50 border-emerald-200 text-[#0A5C46]'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {wotdMsg.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                <span>{wotdMsg.msg}</span>
              </div>
            )}
          </div>

          {/* Recent Scheduled WOTDs */}
          {recentWotds.length > 0 && (
            <div className="card-plain space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                সাম্প্রতিক নির্ধারিত Word of the Day
              </h3>
              <div className="divide-y divide-slate-100">
                {recentWotds.map(item => (
                  <div key={item.wotd_date} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-[#0B2A22]">{item.word?.word}</span>
                      <span className="text-slate-500 ml-2">{item.word?.bangla_meaning}</span>
                    </div>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                      {item.wotd_date}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
