import { useState, useMemo } from 'react'
import { X, FileDown, Trash2, BookMarked, BookmarkCheck, Sparkles } from 'lucide-react'
import { exportArticleNotesPdf, type ArticleNoteItem } from '../lib/articleNotebook'

interface ArticleNotesModalProps {
  isOpen: boolean
  onClose: () => void
  articleTitle: string
  articleMeta: string
  items: ArticleNoteItem[]
  onRemoveItem: (key: string) => void
  onClearAll: () => void
}

export default function ArticleNotesModal({
  isOpen,
  onClose,
  articleTitle,
  articleMeta,
  items,
  onRemoveItem,
  onClearAll,
}: ArticleNotesModalProps) {
  const [filter, setFilter] = useState<'all' | 'saved' | 'phrase'>('all')

  const filteredItems = useMemo(() => {
    if (filter === 'saved') return items.filter(i => i.isSaved)
    if (filter === 'phrase') return items.filter(i => i.kind === 'phrase')
    return items
  }, [items, filter])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#11231D]/45 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-t-[28px] sm:rounded-[28px] p-5 shadow-2xl border border-[#EAE6DC] max-h-[82vh] flex flex-col gap-3.5 animate-slide-up font-ui"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#EAE6DC]">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#08543F]">
              <BookMarked size={13} />
              <span>Article Word Dashboard</span>
            </div>
            <h3 className="font-display text-base font-extrabold text-[#11231D] truncate mt-0.5">
              {articleTitle}
            </h3>
            <p className="text-[11px] text-slate-500">
              ট্যাপ করা ও সেভ করা শব্দ/ফ্রেজ ({items.length}টি · লোকাল সেভ)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 shrink-0"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Filter & Action Toolbar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            {[
              { id: 'all' as const, label: `সব (${items.length})` },
              { id: 'saved' as const, label: `সেভ (${items.filter(i => i.isSaved).length})` },
              { id: 'phrase' as const, label: `ফ্রেজ (${items.filter(i => i.kind === 'phrase').length})` },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                  filter === tab.id
                    ? 'bg-[#08543F] text-white border-[#08543F]'
                    : 'bg-[#FAF9F5] text-slate-600 border-[#EAE6DC] hover:border-[#08543F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {items.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => exportArticleNotesPdf(articleTitle, articleMeta, filteredItems)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#C6F36B] hover:bg-[#b8ea55] text-[#11231D] text-xs font-extrabold shadow-sm transition-colors"
              >
                <FileDown size={14} />
                <span>PDF ডাউনলোড</span>
              </button>
              <button
                type="button"
                onClick={onClearAll}
                className="px-2.5 py-1.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold hover:bg-red-100"
                title="সব মুছুন"
              >
                মুছুন
              </button>
            </div>
          )}
        </div>

        {/* Word / Phrase List */}
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-slate-500">
              <Sparkles size={24} className="mx-auto text-[#08543F]" />
              <p className="text-xs font-bold text-[#11231D]">
                এখনও এই লেখা থেকে কোনো শব্দ বা ফ্রেজ সিলেক্ট করা হয়নি
              </p>
              <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                পড়ার সময় যেকোনো শব্দ বা ফ্রেজে ট্যাপ করলে তা অটোমেটিক এখানে জমা থাকবে এবং PDF হিসেবে ডাউনলোড করতে পারবে।
              </p>
            </div>
          ) : (
            filteredItems.map(item => (
              <div
                key={item.key}
                className="p-3 rounded-2xl border border-[#EAE6DC] bg-[#FAF9F5] flex items-start justify-between gap-2"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-display font-extrabold text-sm text-[#11231D]">
                      {item.text}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        item.kind === 'phrase'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-[#E8F5EE] text-[#08543F]'
                      }`}
                    >
                      {item.kind === 'phrase' ? 'Phrase' : 'Word'}
                    </span>
                    {item.isSaved && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#DCF69A] text-[#11231D] text-[10px] font-extrabold">
                        <BookmarkCheck size={10} />
                        Saved
                      </span>
                    )}
                  </div>
                  {item.banglaMeaning && (
                    <p className="bn-sm font-bold text-[#08543F]">{item.banglaMeaning}</p>
                  )}
                  {(item.synonyms?.length || item.antonyms?.length) ? (
                    <p className="text-[11px] text-slate-600">
                      {item.synonyms?.length ? (
                        <span>
                          <strong>Syn:</strong> {item.synonyms.slice(0, 3).join(', ')}
                        </span>
                      ) : null}
                      {item.antonyms?.length ? (
                        <span>
                          {item.synonyms?.length ? ' · ' : ''}
                          <strong>Ant:</strong> {item.antonyms.slice(0, 2).join(', ')}
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                  {item.sentence && (
                    <p className="text-[11px] text-slate-600 italic leading-relaxed">
                      “{item.sentence}”
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveItem(item.key)}
                  className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 shrink-0"
                  title="তালিকা থেকে বাদ দিন"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
