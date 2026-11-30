"use server";

import { requireAdmin } from "@/lib/admin/auth";
import { MAX_SKILL_ZIP_BYTES, type SkillSummary } from "@/lib/skills/inspect";
import {
  SKILL_BUCKET,
  inspectStoredSkill,
  isSkillUploadPath,
  newSkillUploadPath,
  removeSkillObject,
} from "@/lib/skills/store";

/**
 * Skill zips go from the browser straight to Supabase Storage through a
 * signed upload URL, never through a server action body: actions cap request
 * bodies at 1 MB and Vercel functions at 4.5 MB, while a skill with templates
 * or assets can be bigger. The editor then asks the server to inspect what
 * landed, and the post save re-inspects before attaching it.
 */

export type PrepareSkillUploadResult =
  | { ok: true; path: string; token: string }
  | { ok: false; error: string };

export async function prepareSkillUpload(sizeBytes: number): Promise<PrepareSkillUploadResult> {
  const { supabase } = await requireAdmin();

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "The file is empty." };
  }
  if (sizeBytes > MAX_SKILL_ZIP_BYTES) {
    return { ok: false, error: "The zip is larger than 25 MB." };
  }

  const path = newSkillUploadPath();
  const { data, error } = await supabase.storage
    .from(SKILL_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Couldn't start the upload." };
  }
  return { ok: true, path: data.path, token: data.token };
}

export type InspectSkillUploadResult =
  | { ok: true; path: string; skill: SkillSummary; warnings: string[] }
  | { ok: false; error: string };

/** Validates a freshly uploaded zip; invalid uploads are deleted on the spot. */
export async function inspectSkillUpload(path: string): Promise<InspectSkillUploadResult> {
  const { supabase } = await requireAdmin();

  if (!isSkillUploadPath(path)) return { ok: false, error: "Unknown upload." };

  const result = await inspectStoredSkill(supabase, path);
  if (!result.ok) {
    await removeSkillObject(supabase, path);
    return result;
  }
  return { ok: true, path, skill: result.skill, warnings: result.warnings };
}
