import DOMPurify from 'dompurify';

export const MAX_SVG_VISUAL_BYTES = 30 * 1024; // 30 KB hard cap

export type SanitizeSvgResult =
  | { ok: true; svg: string; bytes: number; aspectRatio: string | null }
  | { ok: false; error: string };

export interface HardcodedColorLintResult {
  count: number;
  samples: string[];
}

function extractViewBoxAspectRatio(svgMarkup: string): string | null {
  const vbMatch = svgMarkup.match(
    /viewBox\s*=\s*["']\s*[-+]?\d*\.?\d+[\s,]+[-+]?\d*\.?\d+[\s,]+(\d*\.?\d+)[\s,]+(\d*\.?\d+)\s*["']/i
  );
  if (!vbMatch) return null;
  const w = Number(vbMatch[1]);
  const h = Number(vbMatch[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return `${w} / ${h}`;
}

export function sanitizeVisualSvg(rawInput: string): SanitizeSvgResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'SVG কোড খালি আছে।' };
  }

  const svgMatch = trimmed.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) {
    return { ok: false, error: 'বৈধ <svg>...</svg> ট্যাগ পাওয়া যায়নি।' };
  }

  const candidate = svgMatch[0];
  const rawBytes = new TextEncoder().encode(candidate).length;
  if (rawBytes > MAX_SVG_VISUAL_BYTES) {
    const kb = (rawBytes / 1024).toFixed(1);
    return {
      ok: false,
      error: `SVG সাইজ ${kb} KB — সর্বোচ্চ সীমা 30 KB। ডায়াগ্রামটি একটু সংক্ষিপ্ত করুন।`,
    };
  }

  const purified = DOMPurify.sanitize(candidate, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'a', 'iframe', 'object', 'embed', 'audio', 'video'],
    FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'onfocus', 'target'],
    RETURN_TRUSTED_TYPE: false,
  });

  if (!purified || !/<svg[\s>]/i.test(purified)) {
    return { ok: false, error: 'স্যানিটাইজ করার পর বৈধ SVG পাওয়া যায়নি।' };
  }

  let finalSvg = purified;

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(purified, 'image/svg+xml');
    const root = doc.documentElement;

    if (root && root.tagName.toLowerCase() === 'svg') {
      const allEls = [root, ...Array.from(root.querySelectorAll('*'))];
      for (const el of allEls) {
        const attrs = Array.from(el.attributes);
        for (const attr of attrs) {
          const name = attr.name.toLowerCase();
          const val = attr.value.trim();

          if (name.startsWith('on')) {
            el.removeAttribute(attr.name);
            continue;
          }

          if ((name === 'href' || name === 'xlink:href') && !val.startsWith('#')) {
            el.removeAttribute(attr.name);
          }
        }

        if (el.tagName.toLowerCase() === 'style') {
          const css = el.textContent || '';
          if (/@import/i.test(css) || /url\(\s*["']?(?!#)/i.test(css)) {
            el.remove();
          }
        }
      }

      if (!root.getAttribute('role')) {
        root.setAttribute('role', 'img');
      }
      if (root.getAttribute('viewBox')) {
        root.setAttribute('width', '100%');
        root.removeAttribute('height');
      }

      finalSvg = new XMLSerializer().serializeToString(root);
    }
  }

  const finalBytes = new TextEncoder().encode(finalSvg).length;
  if (finalBytes > MAX_SVG_VISUAL_BYTES) {
    return { ok: false, error: 'SVG সাইজ 30 KB সীমা অতিক্রম করেছে।' };
  }

  return {
    ok: true,
    svg: finalSvg,
    bytes: finalBytes,
    aspectRatio: extractViewBoxAspectRatio(finalSvg),
  };
}

export function lintSvgHardcodedColors(svg: string): HardcodedColorLintResult {
  const found: string[] = [];
  const attrRegex = /(?:fill|stroke|stop-color|color)\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(svg)) !== null) {
    const val = match[1].trim();
    if (
      !val ||
      val === 'none' ||
      val === 'transparent' ||
      val === 'currentColor' ||
      val.startsWith('var(') ||
      val.startsWith('url(#')
    ) {
      continue;
    }
    found.push(val);
  }

  return {
    count: found.length,
    samples: Array.from(new Set(found)).slice(0, 5),
  };
}

export function autoFixSvgHardcodedColors(svg: string): string {
  return svg
    .replace(/#(?:fff|ffffff|faf6ee|fffdf8|f8fafc)\b/gi, 'var(--ep-v-surface, #FFFDF8)')
    .replace(/\b(?:white)\b(?=["'])/gi, 'var(--ep-v-surface, #FFFDF8)')
    .replace(/#(?:000|000000|111|111111|222|222222|333|333333|1b1f1c|1f2937)\b/gi, 'var(--ep-v-ink, #1B1F1C)')
    .replace(/\b(?:black)\b(?=["'])/gi, 'var(--ep-v-ink, #1B1F1C)')
    .replace(/#(?:555|555555|666|666666|777|777777|5f695f|64748b)\b/gi, 'var(--ep-v-muted, #5F695F)')
    .replace(/#(?:0a5c46|0e6b53|10b981|059669)\b/gi, 'var(--ep-v-brand, #0A5C46)');
}
