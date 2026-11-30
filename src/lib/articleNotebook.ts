export interface ArticleNoteItem {
  key: string
  text: string
  kind: 'word' | 'phrase'
  banglaMeaning?: string
  synonyms?: string[]
  antonyms?: string[]
  sentence?: string
  isSaved: boolean
  tappedAt: string
}

const storageKey = (articleId: string) => `englipro_article_notes_${articleId}`

export function getArticleNotes(articleId: string): ArticleNoteItem[] {
  if (!articleId) return []
  try {
    const raw = localStorage.getItem(storageKey(articleId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function upsertArticleNote(
  articleId: string,
  entry: Omit<ArticleNoteItem, 'tappedAt'>,
  replaceKey?: string
): ArticleNoteItem[] {
  if (!articleId || !entry.key.trim()) return []
  const normKey = entry.key.trim().toLowerCase()
  const normReplace = replaceKey?.trim().toLowerCase()
  const current = getArticleNotes(articleId).filter(
    item => !(normReplace && normReplace !== normKey && item.key === normReplace)
  )
  const existingIdx = current.findIndex(item => item.key === normKey)
  const now = new Date().toISOString()

  let next: ArticleNoteItem[]
  if (existingIdx >= 0) {
    const prev = current[existingIdx]
    const updated: ArticleNoteItem = {
      ...prev,
      text: entry.text || prev.text,
      kind: entry.kind || prev.kind,
      banglaMeaning: entry.banglaMeaning || prev.banglaMeaning,
      synonyms: entry.synonyms?.length ? entry.synonyms : prev.synonyms,
      antonyms: entry.antonyms?.length ? entry.antonyms : prev.antonyms,
      sentence: entry.sentence || prev.sentence,
      isSaved: prev.isSaved || entry.isSaved,
      tappedAt: now,
    }
    next = [updated, ...current.filter((_, idx) => idx !== existingIdx)]
  } else {
    next = [{ ...entry, key: normKey, tappedAt: now }, ...current]
  }

  try {
    localStorage.setItem(storageKey(articleId), JSON.stringify(next.slice(0, 300)))
  } catch {
    // ignore storage quota errors
  }
  return next
}

export function removeArticleNote(articleId: string, key: string): ArticleNoteItem[] {
  const next = getArticleNotes(articleId).filter(item => item.key !== key)
  try {
    localStorage.setItem(storageKey(articleId), JSON.stringify(next))
  } catch {
    // ignore
  }
  return next
}

export function clearArticleNotes(articleId: string): void {
  try {
    localStorage.removeItem(storageKey(articleId))
  } catch {
    // ignore
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Opens a clean, print-ready A4 HTML sheet with Bangla Unicode font support
 * and triggers the browser's native Save-as-PDF print dialog.
 */
export function exportArticleNotesPdf(
  articleTitle: string,
  articleMeta: string,
  items: ArticleNoteItem[]
): void {
  if (items.length === 0) return
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) {
    window.print()
    return
  }

  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>
          <div class="word">${escapeHtml(item.text)}</div>
          <div class="badges">
            <span class="badge ${item.kind === 'phrase' ? 'badge-phrase' : 'badge-word'}">
              ${item.kind === 'phrase' ? 'Phrase' : 'Word'}
            </span>
            ${item.isSaved ? '<span class="badge badge-saved">Saved</span>' : ''}
          </div>
          ${item.banglaMeaning ? `<div class="bn">${escapeHtml(item.banglaMeaning)}</div>` : ''}
          ${
            item.synonyms?.length || item.antonyms?.length
              ? `<div class="synant">${
                  item.synonyms?.length ? `<span><strong>Syn:</strong> ${escapeHtml(item.synonyms.slice(0, 3).join(', '))}</span>` : ''
                }${
                  item.antonyms?.length ? `<span>${item.synonyms?.length ? ' · ' : ''}<strong>Ant:</strong> ${escapeHtml(item.antonyms.slice(0, 2).join(', '))}</span>` : ''
                }</div>`
              : ''
          }
        </td>
        <td class="sentence">${item.sentence ? escapeHtml(item.sentence) : '—'}</td>
      </tr>`
    )
    .join('')

  win.document.write(`<!doctype html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(articleTitle)} — EngliPro Vocabulary</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Noto+Sans+Bengali:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Inter', 'Noto Sans Bengali', system-ui, sans-serif;
      color: #11231D;
      margin: 0;
      padding: 20px;
      background: #fff;
    }
    .header {
      border-bottom: 2px solid #08543F;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .brand {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #08543F;
    }
    h1 {
      font-size: 20px;
      margin: 6px 0 4px;
      line-height: 1.3;
    }
    .meta {
      font-size: 12px;
      color: #475569;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    th {
      text-align: left;
      background: #EEF8D3;
      color: #11231D;
      padding: 8px 10px;
      border: 1px solid #CBD5E1;
      font-weight: 800;
    }
    td {
      padding: 8px 10px;
      border: 1px solid #E2E8F0;
      vertical-align: top;
    }
    .num { width: 34px; text-align: center; font-weight: 700; color: #64748B; }
    .word { font-weight: 800; font-size: 14px; color: #11231D; }
    .badges { margin-top: 3px; display: flex; gap: 4px; flex-wrap: wrap; }
    .badge {
      display: inline-block;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .badge-word { background: #E8F5EE; color: #08543F; }
    .badge-phrase { background: #FEF3C7; color: #92400E; }
    .badge-saved { background: #DCF69A; color: #11231D; }
    .bn { margin-top: 4px; font-weight: 600; color: #08543F; }
    .synant { margin-top: 3px; font-size: 11px; color: #475569; }
    .sentence { color: #334155; line-height: 1.45; font-style: italic; }
    @media print {
      body { padding: 0; }
      tr { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">EngliPro · Article Vocabulary Dashboard</div>
    <h1>${escapeHtml(articleTitle)}</h1>
    <div class="meta">${escapeHtml(articleMeta)} · মোট শব্দ/ফ্রেজ: ${items.length}টি</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th style="width: 36%;">শব্দ / ফ্রেজ ও অর্থ</th>
        <th>আর্টিকেলের বাক্য (Context)</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 350);
    };
  </script>
</body>
</html>`)
  win.document.close()
}
