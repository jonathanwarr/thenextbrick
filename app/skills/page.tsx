import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import BrickCard from "@/components/ui/BrickCard";
import { listPublishedPosts } from "@/lib/posts/queries";
import { formatShortDate } from "@/lib/posts/format";

export const metadata: Metadata = {
  title: "Skills",
  description:
    "Free, ready-to-install Claude skills. Download a skill as a .zip, add it to Claude or Claude Code, and put it to work.",
  alternates: { canonical: "/skills" },
};

/**
 * Every published Skills post. Skills are ordinary posts (category
 * 'skills'), so they also appear in the Library; this page is the
 * skills-only view behind the "Skills" nav link.
 */
export default async function SkillsPage() {
  const skills = await listPublishedPosts({ category: "skills" });

  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-6 lg:px-8 pt-section-y pb-section-b">
        <div className="flex items-center gap-4 mb-5">
          <span
            className="text-[10px] font-bold uppercase whitespace-nowrap"
            style={{ color: "var(--color-text-muted)", letterSpacing: "0.18em" }}
          >
            Skills · Download &amp; Install
          </span>
          <div className="h-px flex-1" style={{ backgroundColor: "var(--color-border)" }} />
        </div>

        <h1
          className="text-2xl sm:text-3xl font-medium mb-3"
          style={{ fontFamily: "var(--font-family-serif)" }}
        >
          Claude skills, ready to install.
        </h1>
        <p
          className="max-w-2xl text-base leading-relaxed mb-10 lg:mb-12"
          style={{ fontFamily: "var(--font-family-serif)", color: "var(--color-text-secondary)" }}
        >
          Each skill packages a repeatable way of working into files Claude can load when the task
          calls for it. Download the zip, add it to Claude or Claude Code, and use it in your own
          work. Every skill is free.
        </p>

        {skills.length === 0 ? (
          <div
            className="rounded-xl p-12 text-center"
            style={{ backgroundColor: "var(--color-surface)", border: "1px dashed var(--color-border)" }}
          >
            <p className="font-medium mb-1">No skills yet.</p>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              The first skills land soon.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 lg:gap-5">
            {skills.map((skill) => (
              <BrickCard
                key={skill.id}
                slug={skill.slug}
                title={skill.title}
                date={formatShortDate(skill.publishedAt)}
                category={skill.category}
                tags={skill.tags}
              />
            ))}
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
