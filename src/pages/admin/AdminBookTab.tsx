import { useState, useMemo, type ChangeEvent } from 'react'
import { BookOpen, Upload, Loader2, CheckCircle2, AlertCircle, Layers } from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface ParsedChapter {
  index: number
  title: string
  body: string
  wordCount: number
}

const CHAPTER_HEADING_RE = /^(?:chapter|part|act|section)\s+(?:[0-9ivxlc]+|[a-z]+)(?:[:.\s-]+.*)?$/i

function countWords(text: string): number {
  return (text.trim().match(/\S+/g) || []).length
}

function cleanBookTitle(raw: string): string {
  return raw
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/\s*(digibook\s*bd|pdfdrive|oceanofpdf|z-lib)\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function cleanBookText(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n')
  // 1. Strip URLs
  text = text.replace(/https?:\/\/\S+/gi, '')
  // 2. Strip standalone page numbers (e.g., lines with just "12" or "Page 12")
  text = text.replace(/^\s*(?:page\s*)?\d{1,4}\s*$/gim, '')
  // 3. Strip back-matter (Notes / Endnotes / References / Bibliography / Index / Acknowledgments) if in last 35%
  const backMatterMatch = text.search(/\n\s*(?:notes|endnotes|references|bibliography|index|acknowledgments)\s*\n/i)
  if (backMatterMatch > text.length * 0.65) {
    text = text.slice(0, backMatterMatch)
  }
  // 4. Remove spaces before punctuation (e.g. "19 , 1987 ," -> "19, 1987,")
  text = text.replace(/\s+([,.;:!?])/g, '$1')
  // 5. Collapse excessive blank lines & spaces
  text = text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n')
  return text.trim()
}

function splitBookIntoChapters(rawText: string, targetWords = 3000): ParsedChapter[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  const lines = normalized.split('\n')
  const headingIndices: number[] = []

  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (trimmed.length > 0 && trimmed.length <= 90 && CHAPTER_HEADING_RE.test(trimmed)) {
      headingIndices.push(idx)
    }
  })

  // Case 1: Explicit "Chapter ..." headings found
  if (headingIndices.length >= 1) {
    const chapters: ParsedChapter[] = []
    // Include any preface before first chapter if substantial
    if (headingIndices[0] > 0) {
      const preface = lines.slice(0, headingIndices[0]).join('\n').trim()
      if (countWords(preface) >= 50) {
        chapters.push({
          index: 1,
          title: 'Introduction / Preface',
          body: preface,
          wordCount: countWords(preface),
        })
      }
    }

    for (let i = 0; i < headingIndices.length; i++) {
      const start = headingIndices[i]
      const end = i + 1 < headingIndices.length ? headingIndices[i + 1] : lines.length
      const title = lines[start].trim()
      const body = lines.slice(start + 1, end).join('\n').trim()
      if (body.length > 0) {
        chapters.push({
          index: chapters.length + 1,
          title,
          body,
          wordCount: countWords(body),
        })
      }
    }
    if (chapters.length > 0) return chapters
  }

  // Case 2: No Chapter headings -> split cleanly by ~targetWords at paragraph boundaries
  const paragraphs = normalized.split(/\n\s*\n/).filter(p => p.trim().length > 0)
  const chunks: ParsedChapter[] = []
  let buffer: string[] = []
  let bufferWords = 0

  for (const para of paragraphs) {
    const wc = countWords(para)
    if (buffer.length > 0 && bufferWords + wc > targetWords) {
      const body = buffer.join('\n\n')
      chunks.push({
        index: chunks.length + 1,
        title: `Chapter ${chunks.length + 1}`,
        body,
        wordCount: bufferWords,
      })
      buffer = [para]
      bufferWords = wc
    } else {
      buffer.push(para)
      bufferWords += wc
    }
  }

  if (buffer.length > 0) {
    const body = buffer.join('\n\n')
    chunks.push({
      index: chunks.length + 1,
      title: `Chapter ${chunks.length + 1}`,
      body,
      wordCount: bufferWords,
    })
  }

  return chunks
}

export default function AdminBookTab() {
  const { user } = useAuth()

  const [bookTitle, setBookTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [section, setSection] = useState<'story' | 'journal' | 'passage'>('story')
  const [level, setLevel] = useState<'easy' | 'bcs' | 'advanced'>('easy')
  const [coverImage, setCoverImage] = useState('')
  const [rawText, setRawText] = useState('')
  const [extractingPdf, setExtractingPdf] = useState(false)
  const [pdfProgress, setPdfProgress] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const chapters = useMemo(() => splitBookIntoChapters(rawText), [rawText])

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setResultMsg(null)

    if (!bookTitle.trim()) {
      setBookTitle(cleanBookTitle(file.name.replace(/\.(pdf|txt|md)$/i, '').replace(/[_-]+/g, ' ')))
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      const text = await file.text()
      setRawText(cleanBookText(text))
      return
    }

    // Extract text from PDF page-by-page while preserving line breaks for Chapter detection
    setExtractingPdf(true)
    setPdfProgress('PDF খোলা হচ্ছে...')
    try {
      const arrayBuf = await file.arrayBuffer()
      const pdf = await pdfjsLib.getDocument({ data: arrayBuf }).promise
      const totalPages = pdf.numPages
      const pageTexts: string[] = []

      for (let p = 1; p <= totalPages; p++) {
        setPdfProgress(`PDF পড়া হচ্ছে... (${p} / ${totalPages} পৃষ্ঠা)`)
        const page = await pdf.getPage(p)
        const content = await page.getTextContent()
        let currentLine = ''
        const lines: string[] = []
        let lastY: number | null = null

        for (const item of content.items as any[]) {
          if (!('str' in item)) continue
          const y = Array.isArray(item.transform) ? item.transform[5] : null
          if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
            if (currentLine.trim()) lines.push(currentLine.trim())
            currentLine = item.str
          } else {
            currentLine += (currentLine && item.str && !currentLine.endsWith(' ') ? ' ' : '') + item.str
          }
          if (item.hasEOL) {
            if (currentLine.trim()) lines.push(currentLine.trim())
            currentLine = ''
          }
          lastY = y
        }
        if (currentLine.trim()) lines.push(currentLine.trim())
        if (lines.length > 0) pageTexts.push(lines.join('\n'))
      }

      const fullText = cleanBookText(pageTexts.join('\n\n').trim())
      if (!fullText) {
        setResultMsg({
          type: 'err',
          text: 'এই PDF থেকে কোনো টেক্সট পাওয়া যায়নি (সম্ভবত এটি স্ক্যান করা ছবির PDF)। সিলেক্টেবল টেক্সটওয়ালা PDF ব্যবহার করুন।',
        })
      } else {
        setRawText(fullText)
        setResultMsg({
          type: 'ok',
          text: `PDF থেকে ${totalPages} পৃষ্ঠার লেখা সফলভাবে লোড হয়েছে! নিচে অধ্যায় প্রিভিউ দেখে পাবলিশ করুন।`,
        })
      }
    } catch (err: any) {
      console.error('PDF extract error:', err)
      setResultMsg({
        type: 'err',
        text: err?.message || 'PDF ফাইলটি পড়া যায়নি।',
      })
    } finally {
      setExtractingPdf(false)
      setPdfProgress('')
      e.target.value = ''
    }
  }

  const handlePublishBook = async () => {
    if (!user || !bookTitle.trim() || chapters.length === 0) return
    setPublishing(true)
    setResultMsg(null)

    try {
      const baseTime = Date.now()
      const cleanBookTitle = bookTitle.trim()

      // Insert chapters with ascending timestamps (1s apart) so ordering is deterministic
      const rows = chapters.map((ch, idx) => ({
        title: `${cleanBookTitle} — ${ch.title}`,
        subtitle: ch.title,
        source: cleanBookTitle,
        author: author.trim() || 'EngliPro Library',
        section,
        level,
        cover_image: coverImage.trim() || null,
        body_md: ch.body,
        bangla_body: null,
        is_published: true,
        published_at: new Date(baseTime + idx * 1000).toISOString(),
        created_by: user.id,
      }))

      const { error } = await supabase.from('articles').insert(rows)
      if (error) throw error

      setResultMsg({
        type: 'ok',
        text: `"${cleanBookTitle}" বইয়ের ${chapters.length}টি অধ্যায় সফলভাবে প্রকাশিত হয়েছে!`,
      })
      setBookTitle('')
      setAuthor('')
      setCoverImage('')
      setRawText('')
    } catch (err: any) {
      setResultMsg({
        type: 'err',
        text: err?.message || 'বই পাবলিশ করতে সমস্যা হয়েছে।',
      })
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="card-plain space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#11231D] flex items-center gap-2">
              <BookOpen size={18} className="text-[#08543F]" />
              <span>বই আপলোড (Auto-Chapter Splitter)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              পুরো বইয়ের লেখা পেস্ট করুন বা `.txt` ফাইল দিন — `"Chapter ..."` লাইন ধরে অটো অধ্যায় ভাগ হয়ে যাবে।
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">বইয়ের নাম (Book Title) *</label>
            <input
              type="text"
              value={bookTitle}
              onChange={e => setBookTitle(e.target.value)}
              placeholder="e.g., The Great Gatsby"
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] text-sm focus:outline-none focus:border-[#08543F]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">লেখক (Author)</label>
            <input
              type="text"
              value={author}
              onChange={e => setAuthor(e.target.value)}
              placeholder="e.g., F. Scott Fitzgerald"
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] text-sm focus:outline-none focus:border-[#08543F]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">ক্যাটাগরি (Category)</label>
            <select
              value={section}
              onChange={e => setSection(e.target.value as 'story' | 'journal' | 'passage')}
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] bg-white text-sm font-semibold focus:outline-none focus:border-[#08543F]"
            >
              <option value="story">গল্পের বই (Storybook)</option>
              <option value="journal">জার্নাল (Journal)</option>
              <option value="passage">BCS প্যাসেজ (Passage)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">লেভেল (Difficulty)</label>
            <select
              value={level}
              onChange={e => setLevel(e.target.value as 'easy' | 'bcs' | 'advanced')}
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] bg-white text-sm font-semibold focus:outline-none focus:border-[#08543F]"
            >
              <option value="easy">Easy · সহজ</option>
              <option value="bcs">BCS · মধ্যম</option>
              <option value="advanced">Advanced · উচ্চতর</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">কভার ইমেজ URL (ঐচ্ছিক)</label>
            <input
              type="url"
              value={coverImage}
              onChange={e => setCoverImage(e.target.value)}
              placeholder="https://..."
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] text-sm focus:outline-none focus:border-[#08543F]"
            />
          </div>
        </div>

        {/* .pdf / .txt Upload + Paste Area */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="text-xs font-bold text-slate-600">বইয়ের ফাইল (.pdf / .txt) বা টেক্সট</label>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#DCF69A] text-[#11231D] text-xs font-extrabold cursor-pointer hover:bg-[#C6F36B] transition-colors">
              {extractingPdf ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              <span>{extractingPdf ? pdfProgress || 'PDF লোড হচ্ছে...' : '.pdf বা .txt আপলোড'}</span>
              <input
                type="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain"
                onChange={handleFileUpload}
                disabled={extractingPdf}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            value={rawText}
            onChange={e => setRawText(e.target.value)}
            rows={8}
            placeholder={'Chapter 1: A New Beginning\nIt was a bright cold day...\n\nChapter 2: The Journey\nThey set out at dawn...'}
            className="w-full p-3 rounded-2xl border border-[#EAE6DC] text-xs font-mono text-slate-800 focus:outline-none focus:border-[#08543F] bg-[#FAF9F5]"
          />
        </div>

        {/* Live Chapter Preview */}
        {chapters.length > 0 && (
          <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-[#EAE6DC] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#08543F] flex items-center gap-1.5">
                <Layers size={14} />
                <span>অধ্যায় প্রিভিউ ({chapters.length}টি অধ্যায় শনাক্ত হয়েছে)</span>
              </span>
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-[#EAE6DC]">
              {chapters.map(ch => (
                <div key={ch.index} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#11231D] truncate">
                    {ch.index}. {ch.title}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#EAE6DC] text-slate-600 font-semibold shrink-0">
                    {ch.wordCount.toLocaleString()} words
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {resultMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              resultMsg.type === 'ok'
                ? 'bg-[#E8F5EE] text-[#08543F] border border-[#BEE3CE]'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {resultMsg.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{resultMsg.text}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handlePublishBook}
          disabled={publishing || !bookTitle.trim() || chapters.length === 0}
          className="btn-primary w-full rounded-full py-3 text-sm disabled:opacity-50"
        >
          {publishing ? <Loader2 size={16} className="animate-spin" /> : <BookOpen size={16} />}
          <span>
            {publishing
              ? 'পাবলিশ হচ্ছে...'
              : `সব অধ্যায় পাবলিশ করুন (${chapters.length}টি)`}
          </span>
        </button>
      </div>
    </div>
  )
}
