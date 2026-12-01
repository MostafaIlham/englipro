import { useState, type ChangeEvent } from 'react'
import {
  GraduationCap,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Trash2,
} from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { supabase } from '../../lib/supabase'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface ExtractedIeltsWord {
  word: string
  word_root: string
  phonetic: string | null
  part_of_speech: string
  bangla_meaning: string
  synonyms: string[]
  antonyms: string[]
  example_en: string | null
  example_bn: string | null
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were', 'been', 'have', 'has',
  'had', 'not', 'but', 'you', 'your', 'they', 'their', 'which', 'will', 'can', 'could', 'would',
  'should', 'about', 'into', 'more', 'some', 'such', 'than', 'then', 'them', 'these', 'those',
  'what', 'when', 'where', 'who', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'most',
  'other', 'over', 'same', 'very', 'also', 'just', 'only', 'page', 'ielts', 'vocabulary', 'word',
  'meaning', 'synonym', 'antonym', 'example', 'noun', 'verb', 'adjective', 'adverb',
])

interface AdminIeltsTabProps {
  onWordsChanged?: () => void
  topic?: 'ielts' | 'barrons800'
}

export default function AdminIeltsTab({
  onWordsChanged,
  topic = 'ielts',
}: AdminIeltsTabProps = {}) {
  const isBarrons = topic === 'barrons800'
  const topicLabel = isBarrons ? "Barron's 800" : 'IELTS'
  const sectionTitle = isBarrons
    ? "Barron's 800 High Frequency Word ইমপোর্টার (AI + Multi-PDF)"
    : 'IELTS ভোকাবুলারি ইমপোর্টার (AI + Multi-PDF)'
  const filterOnlyLabel = isBarrons
    ? "ফিল্টার মোড (শুধু Barron's শব্দ)"
    : 'ফিল্টার মোড (শুধু IELTS শব্দ)'
  const [rawInput, setRawInput] = useState('')
  const [filterMode, setFilterMode] = useState<'all' | 'ielts_only'>('all')
  const [extracting, setExtracting] = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const [words, setWords] = useState<ExtractedIeltsWord[]>([])
  const [selectedPreview, setSelectedPreview] = useState<Set<string>>(new Set())
  const [stats, setStats] = useState<{
    files: number
    totalTokens: number
    alreadyExists: number
    uniqueNew: number
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const saveBtnLabel = isBarrons
    ? `Barron's 800 ব্যাংকে সেভ করুন (${words.length}টি)`
    : `IELTS ভোকাবুলারি ব্যাংকে সেভ করুন (${words.length}টি)`

  const handleMultiFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    setExtracting(true)
    setStatusMsg(null)
    setProgressMsg(`০/${files.length}টি ফাইল পড়া হচ্ছে...`)

    try {
      const combinedTexts: string[] = []
      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx]
        setProgressMsg(`ফাইল পড়া হচ্ছে (${fIdx + 1}/${files.length}): ${file.name}`)
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')

        if (!isPdf) {
          combinedTexts.push(await file.text())
          continue
        }

        const buf = await file.arrayBuffer()
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p)
          const content = await page.getTextContent()
          const pageStr = (content.items as any[])
            .map(it => ('str' in it ? it.str : ''))
            .join(' ')
          if (pageStr.trim()) combinedTexts.push(pageStr)
        }
      }

      const fullText = combinedTexts.join('\n')
      setRawInput(fullText.slice(0, 12000))
      await processWithAi(fullText, files.length)
    } catch (err: any) {
      console.error('IELTS PDF extract error:', err)
      setStatusMsg({
        type: 'err',
        text: err?.message || 'PDF ফাইল থেকে শব্দ বের করা যায়নি।',
      })
    } finally {
      setExtracting(false)
      setProgressMsg('')
      e.target.value = ''
    }
  }

  const processWithAi = async (textToProcess: string, fileCount = 1) => {
    const cleanedText = textToProcess
      .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
      .replace(/\b(?:facebook|blogspot|tanbircox|zippyshare|mediafire|slideshare|ebooks?)\b/gi, ' ')
    const allTokens = cleanedText.toLowerCase().match(/\b[a-z]{2,24}\b/g) || []
    const uniqueSet = new Set<string>()
    for (const t of allTokens) {
      if (filterMode === 'ielts_only' && STOP_WORDS.has(t)) continue
      uniqueSet.add(t)
    }
    const candidateList = Array.from(uniqueSet)

    if (candidateList.length === 0) {
      setStatusMsg({ type: 'err', text: 'কোনো ইংরেজি শব্দ পাওয়া যায়নি।' })
      return
    }

    setExtracting(true)
    setProgressMsg('ডাটাবেজে আগে থাকা শব্দ যাচাই করা হচ্ছে...')

    // Check ALL existing topic dictionary words (both word & word_root) so later PDFs never repeat them
    const { data: existingRows } = await supabase
      .from('dictionary')
      .select('word, word_root')
      .eq('topic', topic)
      .limit(10000)

    const existingSet = new Set<string>()
    for (const r of existingRows || []) {
      const w = String((r as any).word || '').trim().toLowerCase()
      const root = String((r as any).word_root || '').trim().toLowerCase()
      if (w) existingSet.add(w)
      if (root) existingSet.add(root)
    }
    const freshCandidates = candidateList.filter(w => !existingSet.has(w))

    setStats({
      files: fileCount,
      totalTokens: allTokens.length,
      alreadyExists: candidateList.length - freshCandidates.length,
      uniqueNew: freshCandidates.length,
    })

    if (freshCandidates.length === 0) {
      setStatusMsg({
        type: 'ok',
        text: `সব শব্দ (${candidateList.length}টি) ইতিমধ্যেই ${topicLabel} ভোকাবুলারি ব্যাংকে আছে!`,
      })
      setExtracting(false)
      setProgressMsg('')
      return
    }

    // Process ALL unique words in batches of 40, updating the preview list live after each batch
    const collected: ExtractedIeltsWord[] = []
    const seenWords = new Set<string>(existingSet)
    const batchSize = 40
    let lastErrorText = ''
    let rateLimitHits = 0
    const rateLimitRe = /429|quota|rate.?limit|resource.?exhausted/i
    const authErrorRe = /Unauthorized|Admin|GEMINI_API_KEY|401|403/i

    const extractInvokeError = async (res: { data: any; error: any }): Promise<string | null> => {
      if (res.error) {
        console.warn('AI batch error:', res.error)
        let detail = res.error.message || 'Edge function error'
        try {
          const ctx = (res.error as { context?: Response }).context
          if (ctx && typeof ctx.text === 'function') {
            const rawErr = await ctx.text()
            try {
              const parsed = JSON.parse(rawErr)
              if (parsed?.error) detail = `${ctx.status}: ${String(parsed.error)}`
              else if (rawErr) detail = `${ctx.status}: ${rawErr.slice(0, 160)}`
            } catch {
              if (rawErr) detail = `${ctx.status}: ${rawErr.slice(0, 160)}`
            }
          }
        } catch {
          // ignore parse error
        }
        return detail
      }
      if (res.data?.error) {
        return String(res.data.error)
      }
      return null
    }

    const invokeBatch = async (batch: string[]) => {
      const res = await supabase.functions.invoke('ai-import-article', {
        body: { mode: 'ielts_vocab', rawText: batch.join(', '), filterMode },
      })
      const errDetail = await extractInvokeError(res)
      return { res, errDetail }
    }

    for (let i = 0; i < freshCandidates.length; i += batchSize) {
      const batch = freshCandidates.slice(i, i + batchSize)
      setProgressMsg(
        `AI প্রসেসিং চলছে... (${Math.min(i + batch.length, freshCandidates.length)}/${freshCandidates.length} শব্দ · প্রস্তুত ${collected.length}টি)`
      )
      let { res, errDetail } = await invokeBatch(batch)

      if (errDetail && !authErrorRe.test(errDetail) && !rateLimitRe.test(errDetail)) {
        // Retry once after 3s on transient non-rate-limit error
        await new Promise(r => setTimeout(r, 3000))
        ;({ res, errDetail } = await invokeBatch(batch))
      }

      if (errDetail && rateLimitRe.test(errDetail)) {
        rateLimitHits++
        if (rateLimitHits === 1) {
          setProgressMsg(
            `রেট লিমিট হয়েছে — ১০ সেকেন্ড পর আবার চেষ্টা করা হচ্ছে... (প্রস্তুত ${collected.length}টি)`
          )
          await new Promise(r => setTimeout(r, 10000))
          ;({ res, errDetail } = await invokeBatch(batch))
          if (errDetail && rateLimitRe.test(errDetail)) {
            rateLimitHits++
          }
        }
        if (errDetail && rateLimitHits >= 2) {
          lastErrorText = `AI কোটা/রেট লিমিট পূর্ণ হয়েছে (${errDetail})`
          break
        }
      }

      if (errDetail) {
        if (authErrorRe.test(errDetail)) {
          lastErrorText = errDetail
          break
        }
        if (collected.length === 0) lastErrorText = errDetail
        continue
      }

      const list = Array.isArray(res.data?.words) ? res.data.words : []
      for (const item of list) {
        const w = String(item?.word || '').trim().toLowerCase()
        if (!w || seenWords.has(w) || !item?.bangla_meaning) continue
        seenWords.add(w)
        collected.push({
          word: w,
          word_root: String(item.word_root || w).trim().toLowerCase(),
          phonetic: item.phonetic ? String(item.phonetic).trim() : null,
          part_of_speech: String(item.part_of_speech || 'word').trim(),
          bangla_meaning: String(item.bangla_meaning).trim(),
          synonyms: Array.isArray(item.synonyms) ? item.synonyms.slice(0, 3) : [],
          antonyms: Array.isArray(item.antonyms) ? item.antonyms.slice(0, 2) : [],
          example_en: item.example_en ? String(item.example_en).trim() : null,
          example_bn: item.example_bn ? String(item.example_bn).trim() : null,
        })
      }
      if (collected.length > 0) {
        setWords([...collected])
      }
      if (freshCandidates.length > batchSize && i + batchSize < freshCandidates.length) {
        await new Promise(r => setTimeout(r, 1500))
      }
    }

    setWords(collected)
    setStatusMsg(
      collected.length > 0
        ? {
            type: 'ok',
            text: lastErrorText
              ? `${collected.length}টি শব্দ প্রস্তুত! (কোটা/রেট লিমিটে থেমেছে — আগে এগুলো সেভ করে বাকিগুলো পরে আবার প্রসেস করুন)`
              : `${collected.length}টি ইউনিক ${topicLabel} শব্দ বাংলা অর্থ, Synonym ও Antonym সহ প্রস্তুত!`,
          }
        : {
            type: 'err',
            text: lastErrorText
              ? `AI থেকে শব্দ প্রসেস করা যায়নি (${lastErrorText})`
              : 'AI থেকে শব্দ প্রসেস করা যায়নি। আবার চেষ্টা করুন।',
          }
    )
    setExtracting(false)
    setProgressMsg('')
  }

  const handleSaveToBank = async () => {
    if (words.length === 0) return
    setSaving(true)
    setStatusMsg(null)
    try {
      const rows = words.map(w => ({
        word: w.word,
        word_root: w.word_root || w.word,
        phonetic: w.phonetic,
        part_of_speech: w.part_of_speech,
        difficulty: 'advanced' as const,
        bangla_meaning: w.bangla_meaning,
        synonyms: w.synonyms.length > 0 ? w.synonyms : null,
        antonyms: w.antonyms.length > 0 ? w.antonyms : null,
        example_en: w.example_en,
        example_bn: w.example_bn,
        topic,
      }))

      const { error } = await supabase
        .from('dictionary')
        .upsert(rows, { onConflict: 'word' })

      if (error) throw error

      setStatusMsg({
        type: 'ok',
        text: `${rows.length}টি ${topicLabel} শব্দ সফলভাবে ডাটাবেজে যুক্ত হয়েছে!`,
      })
      setWords([])
      setSelectedPreview(new Set())
      setRawInput('')
      onWordsChanged?.()
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'শব্দগুলো সেভ করতে সমস্যা হয়েছে।',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="card-plain space-y-4">
        <div>
          <h2 className="font-display text-lg font-extrabold text-[#11231D] flex items-center gap-2">
            <GraduationCap size={19} className="text-[#08543F]" />
            <span>{sectionTitle}</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            এক বা একাধিক PDF দিন — রিপিট হওয়া শব্দ অটো বাদ দিয়ে AI বাংলা অর্থ, Synonym, Antonym ও উদাহরণ তৈরি করবে।
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
              filterMode === 'all'
                ? 'bg-[#08543F] text-white border-[#08543F]'
                : 'bg-[#FAF9F5] text-slate-600 border-[#EAE6DC]'
            }`}
          >
            সব শব্দ যোগ করুন (১০০%)
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('ielts_only')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
              filterMode === 'ielts_only'
                ? 'bg-[#08543F] text-white border-[#08543F]'
                : 'bg-[#FAF9F5] text-slate-600 border-[#EAE6DC]'
            }`}
          >
            {filterOnlyLabel}
          </button>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#DCF69A] hover:bg-[#C6F36B] text-[#11231D] text-xs font-extrabold cursor-pointer transition-colors">
            {extracting ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            <span>{extracting ? progressMsg || 'প্রসেসিং...' : 'একাধিক .pdf / .txt আপলোড'}</span>
            <input
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              multiple
              onChange={handleMultiFileUpload}
              disabled={extracting}
              className="hidden"
            />
          </label>

          {rawInput.trim() && !extracting && (
            <button
              type="button"
              onClick={() => processWithAi(rawInput, 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#08543F] text-white text-xs font-extrabold hover:bg-[#064030]"
            >
              <Sparkles size={14} />
              <span>পেস্ট করা টেক্সট AI দিয়ে প্রসেস করুন</span>
            </button>
          )}
        </div>

        <textarea
          value={rawInput}
          onChange={e => setRawInput(e.target.value)}
          rows={4}
          placeholder={`অথবা এখানে ${topicLabel} শব্দের তালিকা / প্যাসেজ পেস্ট করুন (e.g. ubiquitous, mitigate, ephemeral...)`}
          className="w-full p-3 rounded-2xl border border-[#EAE6DC] text-xs font-mono text-slate-800 bg-[#FAF9F5] focus:outline-none focus:border-[#08543F]"
        />

        {stats && (
          <div className="p-2.5 rounded-xl bg-[#FAF9F5] border border-[#EAE6DC] text-xs text-slate-700 flex flex-wrap gap-3">
            <span>ফাইল: <strong>{stats.files}টি</strong></span>
            <span>মোট শব্দ স্ক্যান: <strong>{stats.totalTokens}</strong></span>
            {stats.alreadyExists > 0 && (
              <span>আগেই ছিল (বাদ): <strong className="text-amber-700">{stats.alreadyExists}টি</strong></span>
            )}
            <span>নতুন ইউনিক শব্দ: <strong className="text-[#08543F]">{stats.uniqueNew}টি</strong></span>
          </div>
        )}

        {statusMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              statusMsg.type === 'ok'
                ? 'bg-[#E8F5EE] text-[#08543F] border border-[#BEE3CE]'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {statusMsg.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {words.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap px-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPreview.size === words.length) setSelectedPreview(new Set())
                    else setSelectedPreview(new Set(words.map(w => w.word)))
                  }}
                  className="px-3 py-1 rounded-full border border-[#EAE6DC] bg-[#FAF9F5] hover:border-[#08543F] text-xs font-bold text-[#11231D]"
                >
                  {selectedPreview.size === words.length ? 'সব আনসিলেক্ট' : `সব সিলেক্ট (${words.length})`}
                </button>
                {selectedPreview.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setWords(prev => prev.filter(w => !selectedPreview.has(w.word)))
                      setSelectedPreview(new Set())
                    }}
                    className="px-3 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 text-xs font-bold inline-flex items-center gap-1 hover:bg-red-100"
                  >
                    <Trash2 size={12} />
                    <span>সিলেক্ট করা বাদ দিন ({selectedPreview.size})</span>
                  </button>
                )}
              </div>
              <span className="text-[11px] font-bold text-slate-500">
                মোট প্রস্তুত: {words.length}টি
              </span>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-[#EAE6DC] border border-[#EAE6DC] rounded-2xl bg-white px-3">
              {words.map((w, idx) => {
                const isChecked = selectedPreview.has(w.word)
                return (
                <div key={w.word} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                  <label className="pt-0.5 shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() =>
                        setSelectedPreview(prev => {
                          const next = new Set(prev)
                          if (next.has(w.word)) next.delete(w.word)
                          else next.add(w.word)
                          return next
                        })
                      }
                      className="w-4 h-4 accent-[#08543F] rounded cursor-pointer"
                    />
                  </label>
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-display font-extrabold text-sm text-[#11231D]">
                        {idx + 1}. {w.word}
                      </span>
                      {w.phonetic && <span className="text-slate-500">{w.phonetic}</span>}
                      <span className="px-2 py-0.5 rounded-full bg-[#E8F5EE] text-[#08543F] text-[10px] font-bold">
                        {w.part_of_speech}
                      </span>
                    </div>
                    <p className="bn-sm font-bold text-[#08543F]">{w.bangla_meaning}</p>
                    {w.synonyms.length > 0 && (
                      <p className="text-[11px] text-slate-600">
                        <strong>Syn:</strong> {w.synonyms.join(', ')}
                        {w.antonyms.length > 0 ? ` · Ant: ${w.antonyms.join(', ')}` : ''}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWords(prev => prev.filter(x => x.word !== w.word))
                      setSelectedPreview(prev => {
                        const next = new Set(prev)
                        next.delete(w.word)
                        return next
                      })
                    }}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 shrink-0"
                    title="বাদ দিন"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )})}
            </div>

            <button
              type="button"
              onClick={handleSaveToBank}
              disabled={saving}
              className="btn-primary w-full rounded-full py-3 text-sm"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              <span>
                {saving ? 'সেভ হচ্ছে...' : saveBtnLabel}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
