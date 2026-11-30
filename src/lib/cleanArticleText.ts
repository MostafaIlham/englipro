/**
 * Strips leaked inline JavaScript blocks (e.g. from RSS feeds like Daily Star
 * where rss2json strips <script> tags but leaves the JS text inside description)
 * using brace-depth matching, and decodes common HTML entities.
 */
function stripBalancedJsCall(text: string, markerRegex: RegExp): string {
  let out = text
  let match: RegExpExecArray | null
  while ((match = markerRegex.exec(out)) !== null) {
    const startIdx = match.index
    const firstBrace = out.indexOf('{', startIdx)
    if (firstBrace === -1) break

    let depth = 0
    let endIdx = firstBrace
    for (let i = firstBrace; i < out.length; i++) {
      if (out[i] === '{') depth++
      else if (out[i] === '}') {
        depth--
        if (depth === 0) {
          endIdx = i + 1
          break
        }
      }
    }
    // Consume trailing `);` or `;`
    while (endIdx < out.length && /[\s);]/.test(out[endIdx])) {
      endIdx++
    }
    out = out.slice(0, startIdx) + ' ' + out.slice(endIdx)
  }
  return out
}

function toSentenceCaseOpening(lead: string): string {
  const words = lead.toLowerCase().split(/\s+/)
  return words
    .map((w, idx) => {
      if (idx === 0) return w.charAt(0).toUpperCase() + w.slice(1)
      if (w === 'i') return 'I'
      return w
    })
    .join(' ')
}

function normalizeMergedCapsOpening(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map(para => {
      const trimmed = para.trim()
      if (!trimmed || /^(?:##\s|!\[|\[BOX|>)/i.test(trimmed)) return para

      // 1. Merged multi-word ALL-CAPS + TitleCase word (e.g. "THE FATE OFBritish Cycling" -> "The fate of British Cycling")
      let fixed = trimmed.replace(
        /^([A-Z]{2,}(?:[\s,]+[A-Z0-9'’"-]+)+)([A-Z][a-z]{2,}\b)/,
        (_, lead: string, nextWord: string) => `${toSentenceCaseOpening(lead)} ${nextWord}`
      )

      // 2. Merged multi-word ALL-CAPS + lowercase word (e.g. "IN 2001, RESEARCHERSin" -> "In 2001, researchers in")
      fixed = fixed.replace(
        /^([A-Z]{2,}(?:[\s,]+\d{4})?[\s,]+[A-Z]{2,})([a-z]{2,}\b)/,
        (_, lead: string, tail: string) => `${toSentenceCaseOpening(lead)} ${tail}`
      )

      // 3. Multi-word ALL-CAPS opening before normal text (e.g. "IN HIS AWARD-WINNING BOOK, Guns")
      fixed = fixed.replace(
        /^([A-Z]{2,}(?:[\s,]+[A-Z0-9'’"-]+){1,8})(?=\s+[A-Za-z])/,
        (_, lead: string) => toSentenceCaseOpening(lead)
      )

      return fixed
    })
    .join('\n\n')
}

export function cleanArticleText(raw: string): string {
  if (!raw) return ''

  let cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  cleaned = stripBalancedJsCall(cleaned, /\b(?:document|window)\.addEventListener\s*\(/i)

  const decoded = cleaned
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;|&lsquo;|&apos;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&mdash;|&ndash;/gi, '—')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/(?:^|\n\s*\n)(?:i?mage\s+source|image\s+caption|media\s+playback\s+is\s+unsupported)[^\n]*/gi, '')
    .replace(/[ \t]+/g, ' ')
    .trim()

  return normalizeMergedCapsOpening(decoded)
}
