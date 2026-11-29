export interface BookBoxBlock {
  type: 'box'
  title?: string
  text: string
}

/**
 * Serializes a manual box block into body_md markdown so existing chapters
 * and plain paragraphs remain unchanged.
 */
export function serializeBoxBlock(text: string, title?: string): string {
  const cleanText = text.trim()
  const cleanTitle = (title || '').replace(/"/g, "'").trim()
  if (cleanTitle) {
    return `[BOX title="${cleanTitle}"]\n${cleanText}\n[/BOX]`
  }
  return `[BOX]\n${cleanText}\n[/BOX]`
}

/**
 * Parses a paragraph/block into `{ type: 'box', title?, text }` if it is a box block.
 * Supports:
 * - `[BOX]...[/BOX]` and `[BOX title="..."]...[/BOX]`
 * - `:::box ... :::`
 * - Markdown blockquotes `> ...`
 */
export function parseBookCallout(rawPara: string): BookBoxBlock | null {
  const para = rawPara.trim()
  if (!para) return null

  const boxMatch = para.match(/^\[BOX(?:\s+title="([^"]*)")?\]\s*([\s\S]+?)\s*\[\/BOX\]$/i)
  if (boxMatch) {
    const title = boxMatch[1]?.trim() || undefined
    const text = boxMatch[2].trim()
    if (!text) return null
    return { type: 'box', title, text }
  }

  const fenceMatch = para.match(/^:::box(?:\s+title="([^"]*)")?\s+([\s\S]+?)\s*:::$/)
  if (fenceMatch) {
    const title = fenceMatch[1]?.trim() || undefined
    const text = fenceMatch[2].trim()
    if (!text) return null
    return { type: 'box', title, text }
  }

  if (/^>\s?/.test(para)) {
    const stripped = para
      .split('\n')
      .map(line => line.replace(/^>\s?/, ''))
      .join(' ')
      .trim()
    if (!stripped) return null
    return { type: 'box', text: stripped }
  }

  return null
}
