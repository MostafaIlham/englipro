-- Create public Storage bucket `book-images` for optimized WebP book diagrams/figures
insert into storage.buckets (id, name, public)
values ('book-images', 'book-images', true)
on conflict (id) do nothing;

-- Public read access for all learners
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'Public read book-images'
  ) then
    create policy "Public read book-images"
      on storage.objects for select
      using (bucket_id = 'book-images');
  end if;
end $$;

-- Authenticated admin upload/update/delete access
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'Admin upload book-images'
  ) then
    create policy "Admin upload book-images"
      on storage.objects for insert
      with check (
        bucket_id = 'book-images'
        and exists (select 1 from public.admin_users where user_id = auth.uid())
      );
  end if;
end $$;
