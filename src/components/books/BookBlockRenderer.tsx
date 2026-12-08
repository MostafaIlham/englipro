import type { CSSProperties } from 'react'
import TappableText from '../TappableText'
import type { PhraseEntry } from '../../lib/phraseTagger'
import { sanitizeVisualSvg } from '../../lib/svgVisualSanitizer'
import type {
  DraftContentBlock,
  PublishedContentBlock,
  TextMark,
} from '../../types/bookBlocks'

export type ReaderFontSize = 'sm' | 'md' | 'lg'
export type ReaderThemeMode = 'paper' | 'white' | 'sepia' | 'night'

export interface FigureZoomPayload {
  imageUrl: string
  alt: string
  caption?: string
}

export interface BookBlockRendererProps {
  blocks: Array<PublishedContentBlock | DraftContentBlock>
  onWordTap: (
    word: string,
    contextSentence?: string,
    matchedPhrase?: PhraseEntry | null,
  ) => void
  savedWords?: Set<string>
  activeWord?: string | null
  selectedWord?: string | null
  fontSize?: ReaderFontSize
  theme?: ReaderThemeMode
  showHidden?: boolean
  showInsightBoxes?: boolean
  enableDropCap?: boolean
  onFigureClick?: (figure: FigureZoomPayload) => void
}

const FONT_SIZE_CLASS: Record<ReaderFontSize, string> = {
  sm: 'text-[16px] leading-[28px]',
  md: 'text-[18px] sm:text-[19px] leading-[30px] sm:leading-[32px]',
  lg: 'text-[20px] sm:text-[21px] leading-[34px] sm:leading-[36px]',
}

const VISUAL_THEME_VARS: Record<ReaderThemeMode, CSSProperties> = {
  paper: {
    '--ep-v-bg': '#F6F2E9',
    '--ep-v-surface': '#FFFDF8',
    '--ep-v-soft': '#EEF8D3',
    '--ep-v-ink': '#1F2421',
    '--ep-v-muted': '#5F695F',
    '--ep-v-brand': '#0A5C46',
    '--ep-v-accent': '#C99A2E',
    '--ep-v-danger': '#B4452F',
    '--ep-v-border': 'rgba(31, 36, 33, 0.14)',
  } as CSSProperties,
  white: {
    '--ep-v-bg': '#FFFFFF',
    '--ep-v-surface': '#F9FAFB',
    '--ep-v-soft': '#EEF8D3',
    '--ep-v-ink': '#111827',
    '--ep-v-muted': '#4B5563',
    '--ep-v-brand': '#0A5C46',
    '--ep-v-accent': '#B45309',
    '--ep-v-danger': '#B91C1C',
    '--ep-v-border': 'rgba(17, 24, 39, 0.12)',
  } as CSSProperties,
  sepia: {
    '--ep-v-bg': '#EFE5D1',
    '--ep-v-surface': '#F7EFE0',
    '--ep-v-soft': '#EEF8D3',
    '--ep-v-ink': '#2B241D',
    '--ep-v-muted': '#6B5742',
    '--ep-v-brand': '#0A5C46',
    '--ep-v-accent': '#9A6B16',
    '--ep-v-danger': '#A63B26',
    '--ep-v-border': 'rgba(43, 36, 29, 0.16)',
  } as CSSProperties,
  night: {
    '--ep-v-bg': '#141A17',
    '--ep-v-surface': '#1D2522',
    '--ep-v-soft': '#162C23',
    '--ep-v-ink': '#E5E7EB',
    '--ep-v-muted': '#9CA3AF',
    '--ep-v-brand': '#34D399',
    '--ep-v-accent': '#FBBF24',
    '--ep-v-danger': '#F87171',
    '--ep-v-border': 'rgba(229, 231, 235, 0.16)',
  } as CSSProperties,
}

function getThemeTokens(theme: ReaderThemeMode) {
  if (theme === 'night') {
    return {
      body: 'text-[#E5E7EB]',
      headingAccent: 'text-[#E5E7EB]',
      quoteBorder: 'border-[#34D399]',
      boxCard: 'border-y border-r border-white/10 border-l-4 border-l-[#0A5C46] bg-[#132920] text-[#E5E7EB]',
      boxBadge: 'bg-[#0A5C46]/40 text-[#C6F36B] border border-[#34D399]/30',
      boxTitle: 'text-[#C6F36B]',
      figureWrap: 'bg-[#1E2623]/60',
      refBadge: 'bg-[#C6F36B]/15 text-[#C6F36B] border border-[#C6F36B]/30',
      tableHead: 'bg-[#1E2623] text-[#E5E7EB]',
      hiddenBadge: 'bg-terra-soft text-terra border-terra/30',
    }
  }
  if (theme === 'sepia') {
    return {
      body: 'text-[#2B241D]',
      headingAccent: 'text-[#2B241D]',
      quoteBorder: 'border-[#0A5C46]',
      boxCard: 'border-y border-r border-[#2B241D]/10 border-l-4 border-l-[#0A5C46] bg-[#EEF8D3] text-[#1F2421]',
      boxBadge: 'bg-[#0A5C46]/12 text-[#0A5C46] border border-[#0A5C46]/25',
      boxTitle: 'text-[#0A5C46]',
      figureWrap: 'bg-[#E6D7B4]/45',
      refBadge: 'bg-[#8C6D46]/15 text-[#5C4324] border border-[#8C6D46]/25',
      tableHead: 'bg-[#E6D7B4]/65 text-[#2B241D]',
      hiddenBadge: 'bg-terra-soft text-terra border-terra/30',
    }
  }
  if (theme === 'white') {
    return {
      body: 'text-[#111827]',
      headingAccent: 'text-[#111827]',
      quoteBorder: 'border-[#0A5C46]',
      boxCard: 'border-y border-r border-black/10 border-l-4 border-l-[#0A5C46] bg-[#EEF8D3] text-[#111827]',
      boxBadge: 'bg-[#0A5C46]/10 text-[#0A5C46] border border-[#0A5C46]/25',
      boxTitle: 'text-[#0A5C46]',
      figureWrap: 'bg-gray-100',
      refBadge: 'bg-brand-50 text-brand border border-brand/20',
      tableHead: 'bg-gray-100 text-[#111827]',
      hiddenBadge: 'bg-terra-soft text-terra border-terra/30',
    }
  }
  return {
    body: 'text-[#1F2421]',
    headingAccent: 'text-[#1F2421]',
    quoteBorder: 'border-[#0A5C46]',
    boxCard: 'border-y border-r border-[#1F2421]/10 border-l-4 border-l-[#0A5C46] bg-[#EEF8D3] text-[#1F2421]',
    boxBadge: 'bg-[#0A5C46]/10 text-[#0A5C46] border border-[#0A5C46]/25',
    boxTitle: 'text-[#0A5C46]',
    figureWrap: 'bg-surface-2/40',
    refBadge: 'bg-brand-50 text-brand border border-brand/20',
    tableHead: 'bg-surface-2/70 text-[#1F2421]',
    hiddenBadge: 'bg-terra-soft text-terra border-terra/30',
  }
}

function getMarkDelimiter(style: TextMark['style']): string {
  switch (style) {
    case 'bold':
      return '**'
    case 'italic':
      return '*'
    case 'highlight':
      return '=='
  }
}

/**
 * Safely encodes character-offset `TextMark` spans into inline markdown tokens
 * (`**bold**`, `*italic*`, `==highlight==`) consumable by `TappableText`.
 * Resilient against out-of-range offsets, empty slices, and overlapping spans.
 */
function applyMarksToInlineSyntax(
  text: string,
  marks?: TextMark[],
): string {
  if (!text || !marks || marks.length === 0) {
    return text
  }

  const normalized: Array<{ start: number; end: number; style: TextMark['style'] }> = []
  for (const mark of marks) {
    if (!Number.isFinite(mark.start) || !Number.isFinite(mark.end)) {
      continue
    }
    const start = Math.max(0, Math.min(text.length, Math.trunc(mark.start)))
    const end = Math.max(0, Math.min(text.length, Math.trunc(mark.end)))
    if (end > start) {
      normalized.push({ start, end, style: mark.style })
    }
  }

  if (normalized.length === 0) {
    return text
  }

  normalized.sort((a, b) => a.start - b.start || b.end - a.end)

  let result = ''
  let cursor = 0

  for (const mark of normalized) {
    const start = Math.max(cursor, mark.start)
    if (start >= mark.end) {
      continue
    }

    if (start > cursor) {
      result += text.slice(cursor, start)
    }

    const slice = text.slice(start, mark.end)
    const delimiter = getMarkDelimiter(mark.style)
    const conflictChar = mark.style === 'highlight' ? '=' : '*'

    if (!slice.trim() || slice.includes(conflictChar)) {
      result += slice
    } else {
      const leadingLen = slice.length - slice.trimStart().length
      const trailingLen = slice.length - slice.trimEnd().length
      const leading = leadingLen > 0 ? slice.slice(0, leadingLen) : ''
      const trailing = trailingLen > 0 ? slice.slice(slice.length - trailingLen) : ''
      const core = slice.slice(leadingLen, slice.length - trailingLen)
      result += `${leading}${delimiter}${core}${delimiter}${trailing}`
    }

    cursor = mark.end
  }

  if (cursor < text.length) {
    result += text.slice(cursor)
  }

  return result
}

export default function BookBlockRenderer({
  blocks,
  onWordTap,
  savedWords,
  activeWord,
  selectedWord,
  fontSize = 'md',
  theme = 'paper',
  showHidden = false,
  showInsightBoxes = true,
  enableDropCap = true,
  onFigureClick,
}: BookBlockRendererProps) {
  const highlightedWord = activeWord ?? selectedWord ?? null
  const bodySizeClass = FONT_SIZE_CLASS[fontSize]
  const t = getThemeTokens(theme)
  const firstParagraphId = blocks.find(
    (b) => b.type === 'paragraph' && (showHidden || !('hidden' in b && b.hidden === true)),
  )?.id

  return (
    <div className="space-y-1">
      {blocks.map((block) => {
        const isHidden = 'hidden' in block && block.hidden === true
        if (!showHidden && isHidden) {
          return null
        }
        if (!showInsightBoxes && block.type === 'box') {
          return null
        }

        const renderBlockBody = () => {
          switch (block.type) {
            case 'heading': {
              const HeadingTag =
                block.level === 2 ? 'h2' : block.level === 3 ? 'h3' : 'h4'
              const headingClass =
                block.level === 2
                  ? 'text-2xl sm:text-[26px] font-serif font-bold mt-8 mb-3 tracking-tight'
                  : block.level === 3
                    ? 'text-xl font-serif font-semibold mt-6 mb-2 tracking-tight'
                    : 'text-lg font-serif font-semibold mt-5 mb-2'

              return (
                <HeadingTag
                  className={`${headingClass} ${t.headingAccent} [content-visibility:auto]`}
                >
                  <TappableText
                    text={block.text}
                    onWordTap={onWordTap}
                    selectedWord={highlightedWord}
                    savedWords={savedWords}
                  />
                </HeadingTag>
              )
            }

            case 'paragraph': {
              const formatted = applyMarksToInlineSyntax(block.text, block.marks)
              const isFirstParagraph = enableDropCap && block.id === firstParagraphId
              return (
                <p
                  className={`font-serif ${bodySizeClass} ${t.body} my-4 [content-visibility:auto]`}
                >
                  <TappableText
                    text={formatted}
                    onWordTap={onWordTap}
                    isFirstParagraph={isFirstParagraph}
                    enableDropCap={isFirstParagraph}
                    selectedWord={highlightedWord}
                    savedWords={savedWords}
                  />
                </p>
              )
            }

            case 'quote': {
              return (
                <blockquote
                  className={`border-l-[3px] ${t.quoteBorder} pl-4 py-1 my-5 italic opacity-90 font-serif [content-visibility:auto]`}
                >
                  <p className={`${bodySizeClass} ${t.body}`}>
                    <TappableText
                      text={block.text}
                      onWordTap={onWordTap}
                      selectedWord={highlightedWord}
                      savedWords={savedWords}
                    />
                  </p>
                  {block.attribution && (
                    <footer className="not-italic text-xs opacity-70 mt-2 font-sans">
                      — {block.attribution}
                    </footer>
                  )}
                </blockquote>
              )
            }

            case 'list': {
              const ListTag = block.ordered ? 'ol' : 'ul'
              return (
                <ListTag
                  className={`${
                    block.ordered ? 'list-decimal' : 'list-disc'
                  } pl-5 space-y-2 my-4 font-serif ${bodySizeClass} ${t.body} [content-visibility:auto]`}
                >
                  {block.items.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      <TappableText
                        text={item}
                        onWordTap={onWordTap}
                        selectedWord={highlightedWord}
                        savedWords={savedWords}
                      />
                    </li>
                  ))}
                </ListTag>
              )
            }

            case 'box': {
              return (
                <aside
                  aria-label={block.title || 'Phrase Insight'}
                  className={`my-6 rounded-r-[18px] rounded-l-sm px-5 py-4 [content-visibility:auto] shadow-e1 ${t.boxCard}`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold font-sans tracking-wide ${t.boxBadge}`}
                    >
                      সাহিত্যিক নোট · PHRASE INSIGHT
                    </span>
                  </div>
                  {block.title && (
                    <p
                      className={`text-sm font-bold mb-1.5 font-sans tracking-tight ${t.boxTitle}`}
                    >
                      <TappableText
                        text={block.title}
                        onWordTap={onWordTap}
                        selectedWord={highlightedWord}
                        savedWords={savedWords}
                      />
                    </p>
                  )}
                  <div className="space-y-2.5">
                    {block.paragraphs.map((paragraph, idx) => (
                      <p key={idx} className={`${bodySizeClass} font-serif`}>
                        <TappableText
                          text={paragraph}
                          onWordTap={onWordTap}
                          selectedWord={highlightedWord}
                          savedWords={savedWords}
                        />
                      </p>
                    ))}
                  </div>
                </aside>
              )
            }

            case 'figure': {
              const hasAspect = block.width > 0 && block.height > 0
              const imgNode = (
                <img
                  src={block.imageUrl}
                  alt={block.alt}
                  loading="lazy"
                  width={block.width > 0 ? block.width : undefined}
                  height={block.height > 0 ? block.height : undefined}
                  style={
                    hasAspect
                      ? { aspectRatio: `${block.width} / ${block.height}` }
                      : undefined
                  }
                  className="w-full h-auto object-contain block"
                />
              )

              return (
                <figure
                  className={`my-6 rounded-card overflow-hidden border border-current/10 ${t.figureWrap} [content-visibility:auto]`}
                >
                  {onFigureClick ? (
                    <button
                      type="button"
                      onClick={() =>
                        onFigureClick({
                          imageUrl: block.imageUrl,
                          alt: block.alt,
                          caption: block.caption,
                        })
                      }
                      className="block w-full cursor-zoom-in focus:outline-none"
                    >
                      {imgNode}
                    </button>
                  ) : (
                    imgNode
                  )}

                  {(block.ref || block.caption) && (
                    <figcaption className="px-4 py-3 text-xs leading-relaxed font-sans border-t border-current/10 flex flex-wrap items-baseline gap-2">
                      {block.ref && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${t.refBadge}`}
                        >
                          {block.ref}
                        </span>
                      )}
                      {block.caption && (
                        <span className="opacity-80">
                          <TappableText
                            text={block.caption}
                            onWordTap={onWordTap}
                            selectedWord={highlightedWord}
                            savedWords={savedWords}
                          />
                        </span>
                      )}
                    </figcaption>
                  )}
                </figure>
              )
            }

            case 'table': {
              return (
                <figure className="my-5 rounded-card border border-current/10 overflow-hidden [content-visibility:auto]">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse font-sans text-sm">
                      {block.header && block.header.length > 0 && (
                        <thead className={t.tableHead}>
                          <tr>
                            {block.header.map((cell, cIdx) => (
                              <th
                                key={cIdx}
                                scope="col"
                                className="px-3.5 py-2.5 text-xs font-semibold border-b border-current/10 whitespace-nowrap"
                              >
                                <TappableText
                                  text={cell}
                                  onWordTap={onWordTap}
                                  selectedWord={highlightedWord}
                                  savedWords={savedWords}
                                />
                              </th>
                            ))}
                          </tr>
                        </thead>
                      )}
                      <tbody className="divide-y divide-current/10">
                        {block.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3.5 py-2.5 align-top leading-relaxed"
                              >
                                <TappableText
                                  text={cell}
                                  onWordTap={onWordTap}
                                  selectedWord={highlightedWord}
                                  savedWords={savedWords}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {block.caption && (
                    <figcaption className="px-3.5 py-2.5 text-xs opacity-75 border-t border-current/10 font-sans">
                      <TappableText
                        text={block.caption}
                        onWordTap={onWordTap}
                        selectedWord={highlightedWord}
                        savedWords={savedWords}
                      />
                    </figcaption>
                  )}
                </figure>
              )
            }

            case 'visual': {
              const sanitized = sanitizeVisualSvg(block.svg)
              if (!sanitized.ok) {
                return null
              }

              const cleanSvg = sanitized.svg
              const aspectRatio =
                block.aspectRatio || sanitized.aspectRatio || undefined
              const cleanTerms =
                block.keyTerms?.map((term) => term.trim()).filter(Boolean) ?? []
              const hasFigcaption = Boolean(
                block.ref || block.caption || cleanTerms.length > 0,
              )

              return (
                <figure
                  style={VISUAL_THEME_VARS[theme]}
                  aria-label={block.title || undefined}
                  className="my-6 rounded-card overflow-hidden border border-[var(--ep-v-border)] bg-[var(--ep-v-surface)] text-[var(--ep-v-ink)] [content-visibility:auto]"
                >
                  <div
                    style={aspectRatio ? { aspectRatio } : undefined}
                    className="w-full overflow-hidden p-3 sm:p-4 [&_svg]:w-full [&_svg]:h-auto [&_svg]:block"
                    dangerouslySetInnerHTML={{ __html: cleanSvg }}
                  />

                  {hasFigcaption && (
                    <figcaption className="px-4 py-3 text-xs leading-relaxed font-sans border-t border-[var(--ep-v-border)] bg-[var(--ep-v-bg)] space-y-2">
                      {(block.ref || block.caption) && (
                        <p className="text-[var(--ep-v-ink)]">
                          {block.ref && (
                            <span className="font-bold text-[var(--ep-v-brand)] mr-1.5">
                              {block.ref} ·
                            </span>
                          )}
                          {block.caption && (
                            <span className="text-[var(--ep-v-muted)]">
                              <TappableText
                                text={block.caption}
                                onWordTap={onWordTap}
                                selectedWord={highlightedWord}
                                savedWords={savedWords}
                              />
                            </span>
                          )}
                        </p>
                      )}

                      {cleanTerms.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--ep-v-muted)] mr-0.5">
                            মূল শব্দ:
                          </span>
                          {cleanTerms.map((term, idx) => (
                            <span
                              key={`${term}-${idx}`}
                              className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-[var(--ep-v-border)] bg-[var(--ep-v-surface)] text-[var(--ep-v-ink)] text-xs font-medium"
                            >
                              <TappableText
                                text={term}
                                onWordTap={onWordTap}
                                selectedWord={highlightedWord}
                                savedWords={savedWords}
                              />
                            </span>
                          ))}
                        </div>
                      )}
                    </figcaption>
                  )}
                </figure>
              )
            }

            case 'divider': {
              return (
                <hr className="my-8 border-0 border-t border-current/15 w-24 mx-auto" />
              )
            }
          }
        }

        if (showHidden && isHidden) {
          return (
            <div
              key={block.id}
              className="relative opacity-50 border border-dashed border-terra/40 rounded-card px-3 py-1 my-2"
            >
              <span
                className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border mb-1 ${t.hiddenBadge}`}
              >
                Hidden{'hiddenReason' in block && block.hiddenReason ? `· ${block.hiddenReason}` : ''}
              </span>
              {renderBlockBody()}
            </div>
          )
        }

        return <div key={block.id}>{renderBlockBody()}</div>
      })}
    </div>
  )
}
