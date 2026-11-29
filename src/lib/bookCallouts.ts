export type CalloutKind = 'note' | 'tip' | 'summary' | 'important' | 'warning' | 'quote'

export interface ParsedCallout {
  kind: CalloutKind
  label: string
  body: string
  attribution?: string
}

const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: 'নোট (Note)',
  tip: 'টিপস (Tip)',
  summary: 'মূলকথা (Key Takeaway)',
  important: 'গুরুত্বপূর্ণ (Key Rule)',
  warning: 'সতর্কতা (Caution)',
  quote: 'উক্তি (Quote)',
}

const TAG_KIND_MAP: Record<string, CalloutKind> = {
  NOTE: 'note',
  INFO: 'note',
  REMEMBER: 'note',
  TIP: 'tip',
  PROTIP: 'tip',
  ACTION: 'tip',
  EXERCISE: 'tip',
  PRACTICE: 'tip',
  SUMMARY: 'summary',
  TAKEAWAY: 'summary',
  KEY: 'summary',
  KEYIDEA: 'summary',
  IMPORTANT: 'important',
  RULE: 'important',
  LAW: 'important',
  PRINCIPLE: 'important',
  WARNING: 'warning',
  CAUTION: 'warning',
  MISTAKE: 'warning',
  QUOTE: 'quote',
}

const PREFIX_PATTERNS: Array<{ regex: RegExp; kind: CalloutKind; customLabel?: string }> = [
  { regex: /^(?:chapter\s+summary|summary|in\s+short|bottom\s+line)\s*:\s+/i, kind: 'summary', customLabel: 'সারসংক্ষেপ (Summary)' },
  { regex: /^(?:key\s+takeaways?|key\s+ideas?|takeaways?|key\s+points?)\s*:\s+/i, kind: 'summary', customLabel: 'মূলকথা (Key Takeaway)' },
  { regex: /^(?:pro\s+tip|tip|action\s+step|how\s+to\s+apply|exercise|practice)\s*:\s+/i, kind: 'tip' },
  { regex: /^(?:the\s+(?:1st|2nd|3rd|4th|first|second|third|fourth)\s+law|law\s+#?\d+|rule\s+#?\d+|principle|important)\s*:\s+/i, kind: 'important' },
  { regex: /^(?:warning|caution|common\s+mistake|avoid)\s*:\s+/i, kind: 'warning' },
  { regex: /^(?:note|remember|fyi|editor'?s\s+note)\s*:\s+/i, kind: 'note' },
]

/**
 * Detects whether a paragraph from a book or article should render as a callout box.
 * Supports:
 * 1. GitHub/Obsidian-style callouts: `> [!NOTE] ...`, `> [!TIP] ...`, etc.
 * 2. Markdown blockquotes: `> ...`
 * 3. Explicit `[CALLOUT:type] ... [/CALLOUT]` or `:::type ... :::`
 * 4. Natural book callout prefixes: `Summary:`, `Key Takeaway:`, `Tip:`, `Note:`, `The 1st Law:`, `Warning:`, etc.
 * 5. Standalone attributed pull-quotes: `"..." — Author` (under 420 chars)
 */
export function parseBookCallout(rawPara: string): ParsedCallout | null {
  const para = rawPara.trim()
  if (!para) return null

  // 1. Explicit :::type ... ::: block
  const fenceMatch = para.match(/^:::(\w+)\s+([\s\S]+?)\s*:::$/)
  if (fenceMatch) {
    const rawKind = fenceMatch[1].toUpperCase()
    const kind = TAG_KIND_MAP[rawKind] || 'note'
    return {
      kind,
      label: CALLOUT_LABELS[kind],
      body: fenceMatch[2].trim(),
    }
  }

  // 2. Explicit [CALLOUT:type] ... [/CALLOUT]
  const tagBoxMatch = para.match(/^\[CALLOUT:(\w+)\]\s*([\s\S]+?)\s*\[\/CALLOUT\]$/i)
  if (tagBoxMatch) {
    const kind = TAG_KIND_MAP[tagBoxMatch[1].toUpperCase()] || 'note'
    return {
      kind,
      label: CALLOUT_LABELS[kind],
      body: tagBoxMatch[2].trim(),
    }
  }

  // 3. Markdown blockquote (`> ...`) with optional `[!TYPE]` tag
  if (/^>\s?/.test(para)) {
    const stripped = para
      .split('\n')
      .map(line => line.replace(/^>\s?/, ''))
      .join(' ')
      .trim()

    if (!stripped) return null

    const alertMatch = stripped.match(/^\[!([A-Z]+)\]\s*([\s\S]+)$/i)
    if (alertMatch) {
      const kind = TAG_KIND_MAP[alertMatch[1].toUpperCase()] || 'note'
      return {
        kind,
        label: CALLOUT_LABELS[kind],
        body: alertMatch[2].trim(),
      }
    }

    // Check if the blockquote starts with a known prefix (e.g. `> Tip: ...`)
    for (const p of PREFIX_PATTERNS) {
      const m = stripped.match(p.regex)
      if (m) {
        return {
          kind: p.kind,
          label: p.customLabel || CALLOUT_LABELS[p.kind],
          body: stripped.slice(m[0].length).trim(),
        }
      }
    }

    return {
      kind: 'quote',
      label: CALLOUT_LABELS.quote,
      body: stripped,
    }
  }

  // 4. Natural book callout prefixes (e.g. `Key Takeaway: ...`, `Summary: ...`, `Tip: ...`)
  for (const p of PREFIX_PATTERNS) {
    const m = para.match(p.regex)
    if (m) {
      const body = para.slice(m[0].length).trim()
      if (body.length > 0) {
        return {
          kind: p.kind,
          label: p.customLabel || CALLOUT_LABELS[p.kind],
          body,
        }
      }
    }
  }

  // 5. Standalone attributed quote: `"..." — Author` or `“...” — Author`
  if (para.length <= 420) {
    const quoteAttr = para.match(/^[“"]([^”"]{20,320})[”"]\s*(?:—|--|-)\s*([A-Z][A-Za-z0-9 .,'’-]{2,60})$/)
    if (quoteAttr) {
      return {
        kind: 'quote',
        label: CALLOUT_LABELS.quote,
        body: quoteAttr[1].trim(),
        attribution: quoteAttr[2].trim(),
      }
    }
  }

  return null
}
