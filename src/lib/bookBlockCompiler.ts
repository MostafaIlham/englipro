import type {
  DraftContentBlock,
  PublishedContentBlock,
  TextMark,
} from '../types/bookBlocks';
import { sanitizeVisualSvg } from './svgVisualSanitizer';

const WORD_CHAR_PATTERN = /[\p{L}\p{N}]/u;

function cloneMarks(marks?: TextMark[]): TextMark[] | undefined {
  if (!marks || marks.length === 0) {
    return undefined;
  }
  return marks.map((mark) => ({
    start: mark.start,
    end: mark.end,
    style: mark.style,
  }));
}

function toPublishedBlock(block: DraftContentBlock): PublishedContentBlock {
  switch (block.type) {
    case 'heading':
      return {
        id: block.id,
        type: 'heading',
        level: block.level,
        text: block.text,
      };
    case 'paragraph': {
      const marks = cloneMarks(block.marks);
      return marks !== undefined
        ? {
            id: block.id,
            type: 'paragraph',
            text: block.text,
            marks,
          }
        : {
            id: block.id,
            type: 'paragraph',
            text: block.text,
          };
    }
    case 'quote':
      return block.attribution !== undefined
        ? {
            id: block.id,
            type: 'quote',
            text: block.text,
            attribution: block.attribution,
          }
        : {
            id: block.id,
            type: 'quote',
            text: block.text,
          };
    case 'list':
      return {
        id: block.id,
        type: 'list',
        ordered: block.ordered,
        items: [...block.items],
      };
    case 'box':
      return block.title !== undefined
        ? {
            id: block.id,
            type: 'box',
            title: block.title,
            paragraphs: [...block.paragraphs],
          }
        : {
            id: block.id,
            type: 'box',
            paragraphs: [...block.paragraphs],
          };
    case 'figure':
      return {
        id: block.id,
        type: 'figure',
        imageUrl: block.imageUrl,
        width: block.width,
        height: block.height,
        alt: block.alt,
        ...(block.caption !== undefined ? { caption: block.caption } : {}),
        ...(block.ref !== undefined ? { ref: block.ref } : {}),
      };
    case 'table':
      return {
        id: block.id,
        type: 'table',
        ...(block.header !== undefined ? { header: [...block.header] } : {}),
        rows: block.rows.map((row) => [...row]),
        ...(block.caption !== undefined ? { caption: block.caption } : {}),
      };
    case 'visual': {
      const res = sanitizeVisualSvg(block.svg);
      if (!res.ok) {
        throw new Error(`Visual block "${block.title || block.id}": ${res.error}`);
      }
      const cleanRef = block.ref?.trim();
      const cleanCaption = block.caption?.trim();
      const cleanKeyTerms = block.keyTerms
        ?.map((t) => t.trim())
        .filter(Boolean);
      const aspectRatio = res.aspectRatio ?? block.aspectRatio;
      return {
        id: block.id,
        type: 'visual',
        kind: 'svg',
        svg: res.svg,
        title: block.title.trim(),
        ...(cleanRef ? { ref: cleanRef } : {}),
        ...(cleanCaption ? { caption: cleanCaption } : {}),
        ...(cleanKeyTerms && cleanKeyTerms.length > 0
          ? { keyTerms: cleanKeyTerms }
          : {}),
        ...(aspectRatio ? { aspectRatio } : {}),
      };
    }
    case 'divider':
      return {
        id: block.id,
        type: 'divider',
      };
  }
}

function countWordsInText(text: string | undefined): number {
  if (!text) {
    return 0;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  let count = 0;
  for (const token of trimmed.split(/\s+/)) {
    if (WORD_CHAR_PATTERN.test(token)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Compiles Studio draft blocks into lean, reader-safe published blocks.
 * Excludes hidden blocks and strips `hidden`, `hiddenReason`, and `src`.
 */
export function compileDraftBlocksForPublish(
  draftBlocks: DraftContentBlock[],
): PublishedContentBlock[] {
  const published: PublishedContentBlock[] = [];
  for (const block of draftBlocks) {
    if (block.hidden === true) {
      continue;
    }
    published.push(toPublishedBlock(block));
  }
  return published;
}

/**
 * Counts English and Bangla words across visible content blocks.
 */
export function countWordsInBlocks(
  blocks: Array<DraftContentBlock | PublishedContentBlock>,
): number {
  let total = 0;

  for (const block of blocks) {
    if ('hidden' in block && block.hidden === true) {
      continue;
    }

    switch (block.type) {
      case 'heading':
      case 'paragraph':
        total += countWordsInText(block.text);
        break;
      case 'quote':
        total += countWordsInText(block.text);
        total += countWordsInText(block.attribution);
        break;
      case 'list':
        for (const item of block.items) {
          total += countWordsInText(item);
        }
        break;
      case 'box':
        total += countWordsInText(block.title);
        for (const paragraph of block.paragraphs) {
          total += countWordsInText(paragraph);
        }
        break;
      case 'figure':
        total += countWordsInText(block.caption);
        break;
      case 'table':
        total += countWordsInText(block.caption);
        if (block.header) {
          for (const cell of block.header) {
            total += countWordsInText(cell);
          }
        }
        for (const row of block.rows) {
          for (const cell of row) {
            total += countWordsInText(cell);
          }
        }
        break;
      case 'visual':
        total += countWordsInText(block.caption);
        if (block.keyTerms) {
          for (const term of block.keyTerms) {
            total += countWordsInText(term);
          }
        }
        break;
      case 'divider':
        break;
    }
  }

  return total;
}
