import type { SupabaseClient } from "@supabase/supabase-js";
import { inspectSkillZip, type SkillInspection, type SkillSummary } from "./inspect";

/** Private bucket holding skill zips (see 20261201000000_skills.sql). */
export const SKILL_BUCKET = "skill-files";

/** How long a visitor's download link stays valid after they click. */
export const DOWNLOAD_URL_TTL_SECONDS = 60;

export type SkillFile = {
  postId: string;
  storagePath: string;
  /** Filename visitors receive, e.g. "meeting-notes.zip". */
  fileName: string;
  sizeBytes: number;
  skillName: string;
  skillDescription: string;
  version: string | null;
  fileCount: number;
  updatedAt: Date;
};

type SkillFileRow = {
  post_id: string;
  storage_path: string;
  file_name: string;
  size_bytes: number;
  skill_name: string;
  skill_description: string;
  version: string | null;
  file_count: number;
  updated_at: string;
};

const SKILL_FILE_COLUMNS =
  "post_id, storage_path, file_name, size_bytes, skill_name, skill_description, version, file_count, updated_at";

// skill_files is not in the generated Database types until the migration
// lands and `npm run db:types` is re-run; query it through an untyped client
// scoped to this module rather than hand-editing the generated file (same
// approach app/api/events/route.ts took for site_events).
function skillFiles(client: unknown) {
  return (client as SupabaseClient).from("skill_files");
}

function toSkillFile(row: SkillFileRow): SkillFile {
  return {
    postId: row.post_id,
    storagePath: row.storage_path,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    skillName: row.skill_name,
    skillDescription: row.skill_description,
    version: row.version,
    fileCount: row.file_count,
    updatedAt: new Date(row.updated_at),
  };
}

/**
 * The skill file attached to a post. With the anon client, RLS only returns
 * it once the post is published; the service client sees drafts too.
 */
export async function getSkillFile(client: unknown, postId: string): Promise<SkillFile | null> {
  const { data, error } = await skillFiles(client)
    .select(SKILL_FILE_COLUMNS)
    .eq("post_id", postId)
    .maybeSingle();
  if (error || !data) return null;
  return toSkillFile(data as SkillFileRow);
}

/** Attaches (or replaces) a post's skill file. Service client only. */
export async function saveSkillFile(
  client: unknown,
  postId: string,
  storagePath: string,
  skill: SkillSummary,
): Promise<{ error: string | null }> {
  const { error } = await skillFiles(client).upsert(
    {
      post_id: postId,
      storage_path: storagePath,
      file_name: `${skill.name}.zip`,
      size_bytes: skill.sizeBytes,
      skill_name: skill.name,
      skill_description: skill.description,
      version: skill.version,
      file_count: skill.fileCount,
    },
    { onConflict: "post_id" },
  );
  return { error: error?.message ?? null };
}

/**
 * Paths minted by prepareSkillUpload. Anything else arriving from the editor
 * is refused, so a tampered form can't point a post at an arbitrary object.
 */
const UPLOAD_PATH = /^uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/;

export function isSkillUploadPath(path: string): boolean {
  return UPLOAD_PATH.test(path);
}

export function newSkillUploadPath(): string {
  return `uploads/${crypto.randomUUID()}.zip`;
}

/** Downloads an uploaded zip from storage and validates it. Service client only. */
export async function inspectStoredSkill(
  client: unknown,
  storagePath: string,
): Promise<SkillInspection> {
  const { data, error } = await (client as SupabaseClient).storage
    .from(SKILL_BUCKET)
    .download(storagePath);
  if (error || !data) {
    return { ok: false, error: "The uploaded file couldn't be found. Upload it again." };
  }
  return inspectSkillZip(new Uint8Array(await data.arrayBuffer()));
}

/** Best-effort delete; a leftover object costs storage, not correctness. */
export async function removeSkillObject(client: unknown, storagePath: string): Promise<void> {
  const { error } = await (client as SupabaseClient).storage
    .from(SKILL_BUCKET)
    .remove([storagePath]);
  if (error) console.error("skill-files remove error", storagePath, error);
}
