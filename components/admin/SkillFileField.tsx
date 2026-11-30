"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatBytes } from "@/lib/skills/format";
import {
  inspectSkillUpload,
  prepareSkillUpload,
} from "@/app/admin/posts/skill-actions";

export type SkillFileView = {
  fileName: string;
  sizeBytes: number;
  skillName: string;
  version: string | null;
  fileCount: number;
  updatedAtIso: string;
};

type UploadState =
  | { kind: "idle" }
  | { kind: "working"; label: string }
  | {
      kind: "ready";
      path: string;
      fileName: string;
      sizeBytes: number;
      version: string | null;
      fileCount: number;
      warnings: string[];
    }
  | { kind: "error"; message: string };

const MAX_BYTES = 25 * 1024 * 1024;

/**
 * The editor's skill .zip picker. Shown only while the Type select reads
 * "Skills" (it listens to that select rather than owning it, so the rest of
 * the form stays server-rendered).
 *
 * The zip uploads straight to storage via a signed URL, the server inspects
 * it, and only then does a hidden `skill_upload_path` input appear — which is
 * also what lights up the Save button, since SaveBar watches for added
 * inputs. The file input itself has no name, so the zip is never part of the
 * form submission. Nothing is attached to the post until Save, which
 * re-validates the upload server-side.
 */
export default function SkillFileField({
  initialCategory,
  current,
  downloadHref,
}: {
  initialCategory: string;
  current: SkillFileView | null;
  /** Admin download of the attached file; works for drafts too. */
  downloadHref: string | null;
}) {
  const [visible, setVisible] = useState(initialCategory === "skills");
  const [state, setState] = useState<UploadState>({ kind: "idle" });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const form = rootRef.current?.closest("form");
    const select = form?.elements.namedItem("category");
    if (!(select instanceof HTMLSelectElement)) return;
    const onChange = () => setVisible(select.value === "skills");
    select.addEventListener("change", onChange);
    return () => select.removeEventListener("change", onChange);
  }, []);

  async function handleFile(file: File) {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setState({ kind: "error", message: "Choose a .zip file." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setState({ kind: "error", message: "The zip is larger than 25 MB." });
      return;
    }

    try {
      setState({ kind: "working", label: "Uploading…" });
      const prepared = await prepareSkillUpload(file.size);
      if (!prepared.ok) {
        setState({ kind: "error", message: prepared.error });
        return;
      }

      const { error: uploadError } = await createClient()
        .storage.from("skill-files")
        .uploadToSignedUrl(prepared.path, prepared.token, file, {
          contentType: "application/zip",
        });
      if (uploadError) {
        setState({ kind: "error", message: `Upload failed: ${uploadError.message}` });
        return;
      }

      setState({ kind: "working", label: "Checking the skill…" });
      const inspected = await inspectSkillUpload(prepared.path);
      if (!inspected.ok) {
        setState({ kind: "error", message: inspected.error });
        return;
      }

      setState({
        kind: "ready",
        path: inspected.path,
        fileName: `${inspected.skill.name}.zip`,
        sizeBytes: inspected.skill.sizeBytes,
        version: inspected.skill.version,
        fileCount: inspected.skill.fileCount,
        warnings: inspected.warnings,
      });
    } catch (cause) {
      setState({
        kind: "error",
        message: cause instanceof Error ? cause.message : "The upload failed.",
      });
    } finally {
      // Let the same file be picked again after fixing it.
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const busy = state.kind === "working";

  return (
    <div ref={rootRef} hidden={!visible}>
      <span className="block text-sm font-medium mb-1.5">
        Skill file (.zip)
        <span style={{ color: "var(--color-primary)" }}> *</span>
      </span>

      <div
        className="rounded-lg px-4 py-3 space-y-3"
        style={{ backgroundColor: "var(--color-bg)", border: "1px solid var(--color-border)" }}
      >
        {current ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-medium">{current.fileName}</span>
            <span style={{ color: "var(--color-text-secondary)" }}>
              {[
                current.version ? `v${current.version}` : null,
                `${current.fileCount} ${current.fileCount === 1 ? "file" : "files"}`,
                formatBytes(current.sizeBytes),
                `updated ${new Date(current.updatedAtIso).toLocaleDateString()}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {downloadHref && (
              <a
                href={downloadHref}
                className="underline hover:opacity-70"
                style={{ color: "var(--color-primary)" }}
              >
                Download
              </a>
            )}
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            No skill file yet. Drafts can be saved without one; publishing needs it.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="px-3 py-1.5 text-sm rounded-full transition-opacity hover:opacity-80 cursor-pointer disabled:opacity-50 disabled:cursor-default"
            style={{
              backgroundColor: "var(--color-surface)",
              color: "var(--color-text-primary)",
              border: "1px solid var(--color-border)",
            }}
          >
            {current || state.kind === "ready" ? "Replace .zip" : "Choose .zip"}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
          {state.kind === "working" && (
            <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {state.label}
            </span>
          )}
          {state.kind === "error" && (
            <span className="text-sm" role="alert" style={{ color: "var(--color-primary)" }}>
              {state.message}
            </span>
          )}
        </div>

        {state.kind === "ready" && (
          <div className="space-y-2 text-sm">
            <p>
              <span className="font-medium">{state.fileName}</span>{" "}
              <span style={{ color: "var(--color-text-secondary)" }}>
                {[
                  state.version ? `v${state.version}` : null,
                  `${state.fileCount} ${state.fileCount === 1 ? "file" : "files"}`,
                  formatBytes(state.sizeBytes),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>{" "}
              is ready. Save the post to {current ? "replace the current file" : "attach it"}.
            </p>
            {state.warnings.length > 0 && (
              <ul className="list-disc pl-5 space-y-1" style={{ color: "var(--color-text-secondary)" }}>
                {state.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <input type="hidden" name="skill_upload_path" value={state.path} />
          </div>
        )}
      </div>

      <span className="block text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
        Zip the skill folder (SKILL.md plus any supporting files). Visitors download exactly this
        zip. Up to 25 MB.
      </span>
    </div>
  );
}
