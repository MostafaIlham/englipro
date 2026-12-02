-- ============================================================================
-- Book Studio Pipeline: Tables, RLS (using existing public.is_admin()), Storage
-- ============================================================================

-- 1. Books (public metadata + rights tracking)
CREATE TABLE IF NOT EXISTS public.books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  author text,
  language text NOT NULL DEFAULT 'en',
  category text NOT NULL DEFAULT 'nonfiction'
    CHECK (category IN ('nonfiction', 'ielts', 'bcs', 'story')),
  level text NOT NULL DEFAULT 'bcs'
    CHECK (level IN ('easy', 'bcs', 'advanced')),
  cover_url text,
  source_path text,              -- path in private 'book-sources' bucket
  page_count int,
  start_page int,
  end_page int,
  page_offset int NOT NULL DEFAULT 0, -- printed page 1 = PDF page (1 + page_offset)
  license text,
  rights_note text,
  rights_confirmed boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'parsing', 'review', 'published')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

-- 2. Raw per-page OCR storage (admin-only, enables free re-parsing)
CREATE TABLE IF NOT EXISTS public.book_pages (
  book_id uuid NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  page int NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'done', 'error')),
  ocr jsonb,
  error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (book_id, page)
);

-- 3. Published chapters (public-safe compiled blocks only)
CREATE TABLE IF NOT EXISTS public.book_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  idx int NOT NULL,
  title text NOT NULL,
  start_page int,
  end_page int,
  published_blocks jsonb,        -- compiled blocks (no hidden blocks, no src bbox)
  word_count int NOT NULL DEFAULT 0,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (book_id, idx)
);

-- 4. Working chapter drafts (admin-only, includes hidden blocks + src bboxes)
CREATE TABLE IF NOT EXISTS public.book_chapter_drafts (
  chapter_id uuid PRIMARY KEY REFERENCES public.book_chapters(id) ON DELETE CASCADE,
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Cropped diagram / figure assets metadata
CREATE TABLE IF NOT EXISTS public.book_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  chapter_id uuid REFERENCES public.book_chapters(id) ON DELETE SET NULL,
  page int NOT NULL,
  kind text NOT NULL DEFAULT 'figure'
    CHECK (kind IN ('figure', 'table', 'cover')),
  storage_path text NOT NULL,    -- path in public 'book-assets' bucket
  width int,
  height int,
  bbox jsonb,                    -- normalized [x1, y1, x2, y2] in 0..1
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_books_status_published
  ON public.books (status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_book_pages_book_status
  ON public.book_pages (book_id, status);
CREATE INDEX IF NOT EXISTS idx_book_chapters_book_idx
  ON public.book_chapters (book_id, idx);
CREATE INDEX IF NOT EXISTS idx_book_assets_book_page
  ON public.book_assets (book_id, page);

-- Enable RLS on all 5 tables
ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_chapter_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_assets ENABLE ROW LEVEL SECURITY;

-- RLS Policies: books
DROP POLICY IF EXISTS "books_select_published_or_admin" ON public.books;
CREATE POLICY "books_select_published_or_admin" ON public.books
  FOR SELECT USING (status = 'published' OR public.is_admin());

DROP POLICY IF EXISTS "books_admin_insert" ON public.books;
CREATE POLICY "books_admin_insert" ON public.books
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "books_admin_update" ON public.books;
CREATE POLICY "books_admin_update" ON public.books
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "books_admin_delete" ON public.books;
CREATE POLICY "books_admin_delete" ON public.books
  FOR DELETE USING (public.is_admin());

-- RLS Policies: book_pages (strictly admin-only)
DROP POLICY IF EXISTS "book_pages_admin_all" ON public.book_pages;
CREATE POLICY "book_pages_admin_all" ON public.book_pages
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- RLS Policies: book_chapters (readers see only published chapters of published books)
DROP POLICY IF EXISTS "book_chapters_select_published_or_admin" ON public.book_chapters;
CREATE POLICY "book_chapters_select_published_or_admin" ON public.book_chapters
  FOR SELECT USING (
    public.is_admin()
    OR (
      published_at IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.books b
        WHERE b.id = book_chapters.book_id
          AND b.status = 'published'
      )
    )
  );

DROP POLICY IF EXISTS "book_chapters_admin_insert" ON public.book_chapters;
CREATE POLICY "book_chapters_admin_insert" ON public.book_chapters
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "book_chapters_admin_update" ON public.book_chapters;
CREATE POLICY "book_chapters_admin_update" ON public.book_chapters
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "book_chapters_admin_delete" ON public.book_chapters;
CREATE POLICY "book_chapters_admin_delete" ON public.book_chapters
  FOR DELETE USING (public.is_admin());

-- RLS Policies: book_chapter_drafts (strictly admin-only)
DROP POLICY IF EXISTS "book_chapter_drafts_admin_all" ON public.book_chapter_drafts;
CREATE POLICY "book_chapter_drafts_admin_all" ON public.book_chapter_drafts
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- RLS Policies: book_assets (public read for published books, admin full access)
DROP POLICY IF EXISTS "book_assets_select_published_or_admin" ON public.book_assets;
CREATE POLICY "book_assets_select_published_or_admin" ON public.book_assets
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.books b
      WHERE b.id = book_assets.book_id
        AND b.status = 'published'
    )
  );

DROP POLICY IF EXISTS "book_assets_admin_insert" ON public.book_assets;
CREATE POLICY "book_assets_admin_insert" ON public.book_assets
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "book_assets_admin_update" ON public.book_assets;
CREATE POLICY "book_assets_admin_update" ON public.book_assets
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "book_assets_admin_delete" ON public.book_assets;
CREATE POLICY "book_assets_admin_delete" ON public.book_assets
  FOR DELETE USING (public.is_admin());

-- ============================================================================
-- Storage Buckets & Policies
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('book-sources', 'book-sources', false),
  ('book-assets', 'book-assets', true)
ON CONFLICT (id) DO NOTHING;

-- book-sources: strictly admin-only (raw PDFs)
DROP POLICY IF EXISTS "book_sources_admin_all" ON storage.objects;
CREATE POLICY "book_sources_admin_all" ON storage.objects
  FOR ALL
  USING (bucket_id = 'book-sources' AND public.is_admin())
  WITH CHECK (bucket_id = 'book-sources' AND public.is_admin());

-- book-assets: public read, admin write (cropped diagrams/figures)
DROP POLICY IF EXISTS "book_assets_storage_public_read" ON storage.objects;
CREATE POLICY "book_assets_storage_public_read" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'book-assets');

DROP POLICY IF EXISTS "book_assets_storage_admin_write" ON storage.objects;
CREATE POLICY "book_assets_storage_admin_write" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'book-assets' AND public.is_admin());

DROP POLICY IF EXISTS "book_assets_storage_admin_update" ON storage.objects;
CREATE POLICY "book_assets_storage_admin_update" ON storage.objects
  FOR UPDATE USING (bucket_id = 'book-assets' AND public.is_admin())
  WITH CHECK (bucket_id = 'book-assets' AND public.is_admin());

DROP POLICY IF EXISTS "book_assets_storage_admin_delete" ON storage.objects;
CREATE POLICY "book_assets_storage_admin_delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'book-assets' AND public.is_admin());
