import { CategoryIcon } from "@/components/ui/BrickCard";
import { formatFullDate } from "@/lib/posts/format";
import { formatBytes } from "@/lib/skills/format";

export type SkillDownloadFile = {
  fileName: string;
  skillName: string;
  version: string | null;
  fileCount: number;
  sizeBytes: number;
  updatedAt: Date;
};

/**
 * Download card + install steps for a Skills post, shown right under The
 * Brick so the file is the first thing a visitor can act on.
 *
 * The install steps live here, once, rather than in each post body: when
 * Claude's settings move, this is the only place to update.
 */
export default function SkillDownload({
  slug,
  file,
}: {
  slug: string;
  file: SkillDownloadFile;
}) {
  const details = [
    file.version ? `v${file.version}` : null,
    `${file.fileCount} ${file.fileCount === 1 ? "file" : "files"}`,
    formatBytes(file.sizeBytes),
    `Updated ${formatFullDate(file.updatedAt)}`,
  ].filter(Boolean);

  return (
    <section
      aria-labelledby="skill-download-heading"
      className="rounded-xl mb-10 overflow-hidden"
      style={{ backgroundColor: "var(--color-surface)", border: "1px solid var(--color-border)" }}
    >
      <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        <div
          className="flex items-center justify-center w-10 h-10 rounded-lg shrink-0"
          style={{ backgroundColor: "var(--color-bg)", color: "var(--color-accent)" }}
          aria-hidden="true"
        >
          <CategoryIcon category="skills" size={20} />
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <span
            id="skill-download-heading"
            className="text-[11px] font-bold uppercase tracking-wider"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Download the skill
          </span>
          <span className="font-mono text-base font-medium break-all">{file.skillName}</span>
          <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {details.join(" · ")}
          </span>
        </div>
        <a
          href={`/articles/${slug}/download`}
          rel="nofollow"
          className="self-start sm:self-center shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: "var(--color-primary)", color: "var(--color-dark)" }}
        >
          <DownloadIcon />
          Download .zip
        </a>
      </div>

      <div
        className="px-5 sm:px-6 py-5 border-t grid gap-6 sm:grid-cols-2 text-sm leading-relaxed"
        style={{ borderColor: "var(--color-border)", color: "var(--color-text-primary)" }}
      >
        <div>
          <h2 className="font-semibold mb-2">Install in Claude (web &amp; desktop)</h2>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>Download the zip. Don&apos;t unzip it.</li>
            <li>
              In Claude, open{" "}
              <a
                href="https://claude.ai/customize/skills"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
                style={{ color: "var(--color-primary)" }}
              >
                Customize → Skills
              </a>
              .
            </li>
            <li>Choose Add, upload the zip, and make sure the skill is switched on.</li>
          </ol>
        </div>
        <div>
          <h2 className="font-semibold mb-2">Install in Claude Code</h2>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              Unzip it so the skill sits at{" "}
              {/* Break opportunities only after slashes, never mid-word. */}
              <code className="font-mono text-[0.85em] [overflow-wrap:anywhere]">
                ~/.claude/skills/
                <wbr />
                {file.skillName}/<wbr />
                SKILL.md
              </code>
              , or under <code className="font-mono text-[0.85em]">.claude/skills/</code> in a
              project to share it with that repo.
            </li>
            <li>
              Claude Code picks it up on its own. If it doesn&apos;t appear, run{" "}
              <code className="font-mono text-[0.85em]">/reload-skills</code>.
            </li>
          </ol>
        </div>
        <p className="sm:col-span-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
          Skills can include instructions and scripts that Claude runs. Only install skills from
          sources you trust; you can open the zip and read SKILL.md first.
        </p>
      </div>
    </section>
  );
}

function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}
