-- Skills: downloadable Claude skills published as a fourth content type.
--
-- A skill is an ordinary post with category 'skills', so it inherits the
-- Library, tags, search, featuring, scheduling, preview, RSS and sitemap.
-- What it adds is one downloadable .zip, uploaded by the admin and served
-- exactly as uploaded.
--
--   • posts.category gains 'skills'.
--   • public.skill_files holds the zip's metadata, one row per skill post
--     (1:1, cascades away with the post). Kept in its own table rather than
--     as posts columns so the existing typed post queries are untouched and
--     non-skill posts carry no empty file fields.
--   • Storage bucket 'skill-files' is PRIVATE. The admin uploads through
--     signed upload URLs and visitors download through the
--     /bricks/[slug]/download route, which counts the download and hands out a
--     short-lived signed URL. No storage.objects policies are needed: every
--     access goes through the service role or a signed URL, and unpublished
--     skills are never downloadable.
--
-- Re-runnable: every statement is idempotent.

-- ─────────────────────────────────────────────
-- posts.category: allow 'skills'
-- ─────────────────────────────────────────────
alter table public.posts
  drop constraint if exists posts_category_check;

alter table public.posts
  add constraint posts_category_check
    check (category in ('articles', 'playbooks', 'essays', 'skills'));

-- ─────────────────────────────────────────────
-- skill_files
-- ─────────────────────────────────────────────
create table if not exists public.skill_files (
  post_id           uuid        primary key references public.posts (id) on delete cascade,
  -- Object path inside the 'skill-files' bucket.
  storage_path      text        not null,
  -- Filename visitors receive, e.g. "meeting-notes.zip".
  file_name         text        not null,
  size_bytes        integer     not null check (size_bytes > 0),
  -- From the SKILL.md frontmatter.
  skill_name        text        not null,
  skill_description text        not null,
  version           text,
  file_count        integer     not null check (file_count > 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

drop trigger if exists skill_files_set_updated_at on public.skill_files;
create trigger skill_files_set_updated_at
  before update on public.skill_files
  for each row execute function public.set_updated_at();

alter table public.skill_files enable row level security;

drop policy if exists "skill_files admin all" on public.skill_files;
create policy "skill_files admin all" on public.skill_files
  using (public.is_admin())
  with check (public.is_admin());

-- Visitors can read a skill's file details only once its post is published,
-- mirroring "post_tags read published".
drop policy if exists "skill_files read published" on public.skill_files;
create policy "skill_files read published" on public.skill_files
  for select
  using (exists (
    select 1 from public.posts p
    where p.id = skill_files.post_id
      and p.status = 'published'
  ));

-- ─────────────────────────────────────────────
-- Storage bucket: skill-files (private, zips only, 25 MB per file)
-- ─────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'skill-files',
  'skill-files',
  false,
  26214400,
  array['application/zip', 'application/x-zip-compressed']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
