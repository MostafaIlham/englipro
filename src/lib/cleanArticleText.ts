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

export function cleanArticleText(raw: string): string {
  if (!raw) return ''

  let cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  cleaned = stripBalancedJsCall(cleaned, /\b(?:document|window)\.addEventListener\s*\(/i)

  return cleaned
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;|&ndash;/g, '—')
    .replace(/[ \t]+/g, ' ')
    .trim()
}
