/**
 * Core content-block and database row types for EngliPro's Book PDF -> Reader pipeline.
 * Strict TypeScript definitions (zero `any`).
 */

/** Inline character-offset formatting range applied to paragraph text. */
export interface TextMark {
  start: number;
  end: number;
  style: 'bold' | 'italic' | 'highlight';
}

/** Normalized page provenance metadata attached only in Studio drafts. */
export interface BlockSourceMeta {
  page: number;
  bbox: [number, number, number, number];
  confidence?: number;
}

/** Reasons a Studio block may be excluded when compiling a chapter for readers. */
export type HiddenReason =
  | 'front-matter'
  | 'back-matter'
  | 'junk'
  | 'diagram-label'
  | 'footnote'
  | 'manual';

/** Administrative draft-only metadata stored alongside content block bodies. */
export interface DraftBlockMeta {
  id: string;
  hidden?: boolean;
  hiddenReason?: HiddenReason;
  src?: BlockSourceMeta;
}

/** Discriminated union of all structured reader content block bodies. */
export type ContentBlockBody =
  | { type: 'heading'; level: 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string; marks?: TextMark[] }
  | { type: 'quote'; text: string; attribution?: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'box'; title?: string; paragraphs: string[] }
  | {
      type: 'figure';
      imageUrl: string;
      width: number;
      height: number;
      caption?: string;
      alt: string;
      ref?: string;
    }
  | { type: 'table'; header?: string[]; rows: string[][]; caption?: string }
  | {
      type: 'visual';
      kind: 'svg';
      svg: string;           // sanitized inline <svg>...</svg> (max 30 KB)
      title: string;         // accessible aria-label & admin preview label (NOT shown as a top bar in reader)
      ref?: string;          // optional e.g. "Figure 2.1"
      caption?: string;      // optional tappable editorial caption below diagram
      keyTerms?: string[];   // optional tappable English vocabulary chips below caption
      aspectRatio?: string;  // optional e.g. "600 / 265" extracted from viewBox for zero CLS
    }
  | { type: 'divider' };

/** Editable Studio block stored in `book_chapter_drafts.blocks`. */
export type DraftContentBlock = DraftBlockMeta & ContentBlockBody;

/** Lean reader-safe block stored in `book_chapters.published_blocks`. */
export type PublishedContentBlock = { id: string } & ContentBlockBody;

/** Allowed `books.category` values enforced by DB constraint. */
export type BookCategory = 'nonfiction' | 'ielts' | 'bcs' | 'story';

/** Allowed `books.level` values enforced by DB constraint. */
export type BookLevel = 'easy' | 'bcs' | 'advanced';

/** Allowed `books.status` workflow states enforced by DB constraint. */
export type BookStatus = 'draft' | 'parsing' | 'review' | 'published';

/** Allowed `book_pages.status` OCR processing states. */
export type BookPageStatus = 'pending' | 'processing' | 'done' | 'error';

/** Allowed `book_assets.kind` asset categories. */
export type BookAssetKind = 'figure' | 'table' | 'cover';

/** Structured raw per-page OCR payload stored in `book_pages.ocr`. */
export type BookPageOcrPayload = Record<string, unknown>;

/** Row shape matching `public.books`. */
export interface BookRecord {
  id: string;
  title: string;
  author: string | null;
  language: string;
  category: BookCategory;
  level: BookLevel;
  cover_url: string | null;
  source_path: string | null;
  page_count: number | null;
  start_page: number | null;
  end_page: number | null;
  page_offset: number;
  license: string | null;
  rights_note: string | null;
  rights_confirmed: boolean;
  status: BookStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

/** Row shape matching `public.book_pages`. */
export interface BookPageRecord {
  book_id: string;
  page: number;
  status: BookPageStatus;
  ocr: BookPageOcrPayload | null;
  error: string | null;
  updated_at: string;
}

/** Row shape matching `public.book_chapters`. */
export interface BookChapterRecord {
  id: string;
  book_id: string;
  idx: number;
  title: string;
  start_page: number | null;
  end_page: number | null;
  published_blocks: PublishedContentBlock[] | null;
  word_count: number;
  published_at: string | null;
  created_at: string;
}

/** Row shape matching `public.book_chapter_drafts`. */
export interface BookChapterDraftRecord {
  chapter_id: string;
  blocks: DraftContentBlock[];
  updated_at: string;
}

/** Row shape matching `public.book_assets`. */
export interface BookAssetRecord {
  id: string;
  book_id: string;
  chapter_id: string | null;
  page: number;
  kind: BookAssetKind;
  storage_path: string;
  width: number | null;
  height: number | null;
  bbox: [number, number, number, number] | null;
  created_at: string;
}
