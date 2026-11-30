import { unzipSync, strFromU8 } from "fflate";
import yaml from "js-yaml";

/**
 * Validates an uploaded skill .zip before it can be published, so visitors
 * never download a skill that Claude refuses to install.
 *
 * The zip is served to visitors exactly as uploaded; this only reads it.
 * Only SKILL.md is decompressed — every other entry is counted from the zip
 * directory without being inflated, which also keeps a malicious archive
 * from expanding into gigabytes in memory.
 */

/** Matches the 'skill-files' bucket's file_size_limit (25 MB). */
export const MAX_SKILL_ZIP_BYTES = 25 * 1024 * 1024;

/** SKILL.md is instructions, not a payload; anything bigger is a mistake. */
const MAX_SKILL_MD_BYTES = 1024 * 1024;

/**
 * Frontmatter fields the Claude apps (claude.ai upload) accept. Any other
 * field makes the upload fail with a hard error, though Claude Code accepts
 * more (argument-hint, disable-model-invocation, …).
 */
export const CLAUDE_APP_FRONTMATTER_KEYS = [
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
] as const;

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAME_MAX = 64;
const DESCRIPTION_MAX = 1024;

export type SkillSummary = {
  /** Frontmatter `name`. */
  name: string;
  /** Frontmatter `description`. */
  description: string;
  /** `metadata.version`, else a top-level `version`, else null. */
  version: string | null;
  /** Files in the zip (directories and OS junk excluded). */
  fileCount: number;
  sizeBytes: number;
  /** The single top-level folder holding SKILL.md, or null if at the root. */
  rootFolder: string | null;
};

export type SkillInspection =
  | { ok: true; skill: SkillSummary; warnings: string[] }
  | { ok: false; error: string };

/** Finder/Explorer leave these behind when zipping; they are not skill files. */
function isJunk(path: string): boolean {
  return (
    path.startsWith("__MACOSX/") ||
    path.split("/").some((part) => part === ".DS_Store" || part === "Thumbs.db")
  );
}

function isUnsafePath(path: string): boolean {
  return (
    path.startsWith("/") ||
    path.includes("\\") ||
    /^[a-zA-Z]:/.test(path) ||
    path.split("/").some((part) => part === "..")
  );
}

function splitFrontmatter(markdown: string): string | null {
  const text = markdown.replace(/^﻿/, "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return match ? match[1] : null;
}

function asVersion(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export function inspectSkillZip(data: Uint8Array): SkillInspection {
  if (data.byteLength === 0) return { ok: false, error: "The file is empty." };
  if (data.byteLength > MAX_SKILL_ZIP_BYTES) {
    return { ok: false, error: "The zip is larger than 25 MB." };
  }

  // Pass 1: list every entry without inflating any of them.
  const entries: string[] = [];
  let skillMdTooLarge = false;
  try {
    unzipSync(data, {
      filter: (file) => {
        entries.push(file.name);
        if (file.name.endsWith("SKILL.md") && file.originalSize > MAX_SKILL_MD_BYTES) {
          skillMdTooLarge = true;
        }
        return false;
      },
    });
  } catch {
    return { ok: false, error: "That file isn't a readable .zip archive." };
  }

  if (entries.some(isUnsafePath)) {
    return {
      ok: false,
      error: "The zip contains file paths that point outside its own folder. Re-zip the skill folder and try again.",
    };
  }

  const files = entries.filter((name) => !name.endsWith("/") && !isJunk(name));
  if (files.length === 0) return { ok: false, error: "The zip has no files in it." };

  // Accept SKILL.md at the root, or inside one folder that holds everything.
  let rootFolder: string | null = null;
  let skillMdPath: string;
  if (files.includes("SKILL.md")) {
    skillMdPath = "SKILL.md";
  } else {
    const tops = new Set(files.map((f) => f.split("/")[0]));
    const [onlyTop] = Array.from(tops);
    if (tops.size !== 1 || !files.includes(`${onlyTop}/SKILL.md`)) {
      return {
        ok: false,
        error: "No SKILL.md found. It must sit at the top of the zip, or inside a single folder that holds the whole skill.",
      };
    }
    rootFolder = onlyTop;
    skillMdPath = `${onlyTop}/SKILL.md`;
  }

  if (skillMdTooLarge) return { ok: false, error: "SKILL.md is larger than 1 MB." };

  // Pass 2: inflate SKILL.md only.
  let skillMd: string;
  try {
    const out = unzipSync(data, { filter: (file) => file.name === skillMdPath });
    skillMd = strFromU8(out[skillMdPath]);
  } catch {
    return { ok: false, error: "SKILL.md couldn't be read from the zip." };
  }

  const rawFrontmatter = splitFrontmatter(skillMd);
  if (rawFrontmatter === null) {
    return {
      ok: false,
      error: "SKILL.md must start with a frontmatter block: a line of ---, the name and description fields, then another line of ---.",
    };
  }

  let frontmatter: unknown;
  try {
    frontmatter = yaml.load(rawFrontmatter, { schema: yaml.JSON_SCHEMA });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message.split("\n")[0] : "invalid YAML";
    return { ok: false, error: `SKILL.md frontmatter isn't valid YAML (${reason}).` };
  }
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    return { ok: false, error: "SKILL.md frontmatter must be a set of key: value fields." };
  }
  const fields = frontmatter as Record<string, unknown>;

  const name = typeof fields.name === "string" ? fields.name.trim() : "";
  if (!name) return { ok: false, error: "SKILL.md frontmatter is missing `name`." };
  if (name.length > NAME_MAX || !NAME_PATTERN.test(name)) {
    return {
      ok: false,
      error: `The skill name "${name}" must be lowercase letters, numbers and single hyphens, at most ${NAME_MAX} characters.`,
    };
  }

  const description = typeof fields.description === "string" ? fields.description.trim() : "";
  if (!description) {
    return { ok: false, error: "SKILL.md frontmatter is missing `description`." };
  }
  if (description.length > DESCRIPTION_MAX) {
    return {
      ok: false,
      error: `The description is ${description.length} characters; Claude allows at most ${DESCRIPTION_MAX}.`,
    };
  }

  const metadata =
    fields.metadata && typeof fields.metadata === "object" && !Array.isArray(fields.metadata)
      ? (fields.metadata as Record<string, unknown>)
      : {};
  const version = asVersion(metadata.version) ?? asVersion(fields.version);

  const warnings: string[] = [];
  const allowed = new Set<string>(CLAUDE_APP_FRONTMATTER_KEYS);
  const extraKeys = Object.keys(fields).filter((key) => !allowed.has(key));
  if (extraKeys.length > 0) {
    warnings.push(
      `The Claude apps will refuse this upload because of these frontmatter fields: ${extraKeys.join(", ")}. ` +
        "It still works in Claude Code. Remove them (a version can go under metadata) to make it installable everywhere.",
    );
  }
  if (rootFolder === null) {
    warnings.push(
      `The files sit at the top of the zip. Claude Code users who unzip it will need to put them in a folder named "${name}" themselves; zipping the folder instead avoids that.`,
    );
  } else if (rootFolder !== name) {
    warnings.push(
      `The folder is named "${rootFolder}" but the skill is named "${name}". Matching them avoids confusion in Claude Code.`,
    );
  }

  return {
    ok: true,
    skill: {
      name,
      description,
      version,
      fileCount: files.length,
      sizeBytes: data.byteLength,
      rootFolder,
    },
    warnings,
  };
}
