"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/admin/auth";
import { normalizeCategory } from "@/lib/posts/types";
import type { SkillSummary } from "@/lib/skills/inspect";
import {
  getSkillFile,
  inspectStoredSkill,
  isSkillUploadPath,
  removeSkillObject,
  saveSkillFile,
} from "@/lib/skills/store";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

/**
 * Resolves submitted tag slugs against existing tags and links them to the
 * post. Unknown slugs are silently dropped — the UI restricts authors to
 * curated tags, and reaching this code path with an unknown slug indicates
 * either a bug or tampering. Failing the whole save would be hostile; the
 * `tags` table can no longer grow via post saves (migration-only).
 */
async function syncTags(
  supabase: ReturnType<typeof createServiceClient>,
  postId: string,
  tagSlugs: string[],
) {
  const slugs = Array.from(
    new Set(tagSlugs.map((s) => s.trim()).filter(Boolean)),
  );

  await supabase.from("post_tags").delete().eq("post_id", postId);
  if (slugs.length === 0) return;

  const { data: existing } = await supabase
    .from("tags")
    .select("id")
    .in("slug", slugs);

  const tagIds = (existing ?? []).map((t) => t.id);
  if (tagIds.length > 0) {
    await supabase
      .from("post_tags")
      .insert(tagIds.map((tag_id) => ({ post_id: postId, tag_id })));
  }
}

type PostStatus = "draft" | "scheduled" | "published";

/** Every public surface a post can appear on. */
function revalidateListings() {
  revalidatePath("/admin/posts");
  revalidatePath("/articles");
  revalidatePath("/skills");
  revalidatePath("/");
}

/**
 * Validates the skill side of a save before anything is written:
 * - a newly uploaded zip (`skill_upload_path`) is re-inspected server-side,
 *   whatever the editor reported, since the form value is client input;
 * - a skill can't be published or scheduled without a file, so the Library
 *   never shows a Skill with nothing to download.
 *
 * Non-skill posts skip all of this; an attached file is kept (not shown)
 * in case the type is switched back.
 */
async function resolveSkillUpload(
  supabase: ReturnType<typeof createServiceClient>,
  postId: string,
  category: string,
  status: PostStatus,
  uploadPath: string,
): Promise<
  | { ok: true; upload: { path: string; skill: SkillSummary } | null }
  | { ok: false; error: string }
> {
  if (category !== "skills") return { ok: true, upload: null };

  if (uploadPath) {
    if (!isSkillUploadPath(uploadPath)) {
      return { ok: false, error: "Unknown skill upload. Choose the .zip again." };
    }
    const inspection = await inspectStoredSkill(supabase, uploadPath);
    if (!inspection.ok) return { ok: false, error: `Skill file: ${inspection.error}` };
    return { ok: true, upload: { path: uploadPath, skill: inspection.skill } };
  }

  if (status !== "draft") {
    const existing = postId ? await getSkillFile(supabase, postId) : null;
    if (!existing) {
      return {
        ok: false,
        error: "Attach the skill's .zip before publishing or scheduling it. Drafts can be saved without one.",
      };
    }
  }
  return { ok: true, upload: null };
}

/** Attaches a validated upload and deletes the zip it replaces. */
async function attachSkillUpload(
  supabase: ReturnType<typeof createServiceClient>,
  postId: string,
  upload: { path: string; skill: SkillSummary },
): Promise<string | null> {
  const previous = await getSkillFile(supabase, postId);
  const { error } = await saveSkillFile(supabase, postId, upload.path, upload.skill);
  if (error) return `The post saved, but the skill file couldn't be attached: ${error}`;
  if (previous && previous.storagePath !== upload.path) {
    await removeSkillObject(supabase, previous.storagePath);
  }
  return null;
}

/**
 * `published_at` must arrive as an instant — an ISO string carrying `Z` or an
 * offset. A bare `2026-08-06T14:00` would be read as the server's local time
 * (UTC in production), silently turning an author's 2pm into someone else's,
 * so the zone is resolved in the browser (see PublishedAtInput) and anything
 * without one is refused rather than guessed at.
 */
function parseInstant(raw: string): Date | null {
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return null;
  const date = new Date(raw);
  return isNaN(date.getTime()) ? null : date;
}

/**
 * Resolves `published_at` based on status:
 * - draft: always null (ignore submitted value)
 * - scheduled: required + must be in the future
 * - published: defaults to now() if missing; otherwise uses the submitted value
 *
 * Returns the ISO string to persist, or an error message if validation failed.
 */
function resolvePublishedAt(
  status: PostStatus,
  publishedAtRaw: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (status === "draft") return { ok: true, value: null };

  if (status === "scheduled") {
    if (!publishedAtRaw) {
      return { ok: false, error: "Scheduled posts require a publish date." };
    }
    const date = parseInstant(publishedAtRaw);
    if (!date) return { ok: false, error: "Invalid publish date." };
    if (date.getTime() <= Date.now()) {
      return {
        ok: false,
        error: "Scheduled publish date must be in the future.",
      };
    }
    return { ok: true, value: date.toISOString() };
  }

  // published
  if (!publishedAtRaw) return { ok: true, value: new Date().toISOString() };
  const date = parseInstant(publishedAtRaw);
  if (!date) return { ok: false, error: "Invalid publish date." };
  return { ok: true, value: date.toISOString() };
}

export type SavePostOutcome =
  | { ok: true; postId: string }
  // postId is set when the post row was written but a follow-up step failed,
  // so the author lands on the saved post rather than a blank "new" form.
  | { ok: false; error: string; postId?: string };

/**
 * The one save path. Both entry points below run this and nothing else, so
 * "Save" and "Preview" can never drift into saving different things: Preview
 * used to depend on the server redirecting back with `?preview=1`, which meant
 * a slow or failed save left its tab waiting on an outcome that never came.
 *
 * Returns the outcome instead of redirecting, so a caller can await it.
 */
async function persistPost(formData: FormData): Promise<SavePostOutcome> {
  const { supabase, userId } = await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim() || slugify(title);
  const dek = String(formData.get("dek") ?? "").trim() || null;
  const the_brick = String(formData.get("the_brick") ?? "").trim() || null;
  const body_md = String(formData.get("body_md") ?? "");
  const category = normalizeCategory(String(formData.get("category") ?? ""));
  const status = String(formData.get("status") ?? "draft") as PostStatus;
  const tagSlugs = formData.getAll("tags").map((v) => String(v));
  const readTimeRaw = String(formData.get("read_time_min") ?? "").trim();
  const read_time_min = readTimeRaw ? Number(readTimeRaw) : null;
  const publishedAtRaw = String(formData.get("published_at") ?? "").trim();
  const skillUploadPath = String(formData.get("skill_upload_path") ?? "").trim();

  if (!title) return { ok: false, error: "Title is required." };

  const publishedAtResult = resolvePublishedAt(status, publishedAtRaw);
  if (!publishedAtResult.ok) return { ok: false, error: publishedAtResult.error };
  const published_at = publishedAtResult.value;

  const skillResult = await resolveSkillUpload(supabase, id, category, status, skillUploadPath);
  if (!skillResult.ok) return { ok: false, error: skillResult.error };

  if (id) {
    const { error } = await supabase
      .from("posts")
      .update({
        title,
        slug,
        dek,
        the_brick,
        body_md,
        category,
        status,
        read_time_min,
        published_at,
      })
      .eq("id", id);
    if (error) return { ok: false, error: error.message };
    await syncTags(supabase, id, tagSlugs);
    const attachError = skillResult.upload
      ? await attachSkillUpload(supabase, id, skillResult.upload)
      : null;
    revalidateListings();
    revalidatePath(`/admin/posts/${id}`);
    revalidatePath(`/articles/${slug}`);
    if (attachError) return { ok: false, error: attachError, postId: id };
    return { ok: true, postId: id };
  }

  const { data, error } = await supabase
    .from("posts")
    .insert({
      title,
      slug,
      dek,
      the_brick,
      body_md,
      category,
      status,
      featured: false,
      read_time_min,
      published_at,
      author_id: userId,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message ?? "The post could not be created." };
  }
  await syncTags(supabase, data.id, tagSlugs);
  const attachError = skillResult.upload
    ? await attachSkillUpload(supabase, data.id, skillResult.upload)
    : null;
  revalidateListings();
  if (attachError) return { ok: false, error: attachError, postId: data.id };
  return { ok: true, postId: data.id };
}

/** The Save button: saves, then navigates to the editor's saved state. */
export async function savePost(formData: FormData) {
  const outcome = await persistPost(formData);

  if (!outcome.ok) {
    const id = outcome.postId ?? String(formData.get("id") ?? "");
    const target = id ? `/admin/posts/${id}` : "/admin/posts/new";
    redirect(`${target}?error=${encodeURIComponent(outcome.error)}`);
  }
  redirect(`/admin/posts/${outcome.postId}?saved=1`);
}

/**
 * The Preview button: the same save, returned rather than redirected, so the
 * client can await it and only then point the preview tab it opened — or
 * report the failure instead of navigating anywhere.
 */
export async function savePostForPreview(
  formData: FormData,
): Promise<SavePostOutcome> {
  return persistPost(formData);
}

/**
 * Sets (or clears) the single featured post. Featured is managed only here —
 * the editor no longer touches it. When featuring a post we clear any existing
 * featured row first, both so the swap is atomic from the user's view and so we
 * never momentarily violate the `posts_one_featured_idx` unique index.
 */
export async function setFeatured(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const makeFeatured = String(formData.get("featured") ?? "") === "true";

  if (makeFeatured) {
    await supabase.from("posts").update({ featured: false }).eq("featured", true);
    await supabase.from("posts").update({ featured: true }).eq("id", id);
  } else {
    await supabase.from("posts").update({ featured: false }).eq("id", id);
  }

  revalidateListings();
}

export async function deletePost(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  // The skill_files row cascades with the post; the zip in storage does not.
  const skillFile = await getSkillFile(supabase, id);
  const { error } = await supabase.from("posts").delete().eq("id", id);
  if (!error && skillFile) await removeSkillObject(supabase, skillFile.storagePath);
  revalidateListings();
  redirect("/admin/posts");
}
