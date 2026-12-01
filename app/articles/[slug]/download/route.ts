import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { viewerIsAdmin } from "@/lib/admin/auth";
import { DOWNLOAD_URL_TTL_SECONDS, SKILL_BUCKET, getSkillFile } from "@/lib/skills/store";

/**
 * Stable download link for a skill: /articles/<slug>/download.
 *
 * The zips live in a private bucket, so this is the only way to one. It
 * records the download in site_events, then redirects to a signed URL that
 * expires after a minute and makes the browser save the file as
 * "<skill-name>.zip".
 *
 * Published skills download for anyone. Drafts and scheduled skills download
 * only for an admin (so a skill can be test-installed before it goes live),
 * and those downloads aren't counted. Everyone else gets a plain 404.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const supabase = createServiceClient();

  const { data: post } = await supabase
    .from("posts")
    .select("id, status, category")
    .eq("slug", slug)
    .maybeSingle();
  if (!post || post.category !== "skills") return notFound();

  const isPublished = post.status === "published";
  if (!isPublished && !(await viewerIsAdmin())) return notFound();

  const file = await getSkillFile(supabase, post.id);
  if (!file) return notFound();

  const { data: signed, error } = await supabase.storage
    .from(SKILL_BUCKET)
    .createSignedUrl(file.storagePath, DOWNLOAD_URL_TTL_SECONDS, {
      download: file.fileName,
    });
  if (error || !signed) {
    console.error("skill download signing error", slug, error);
    return new NextResponse("The download is unavailable right now. Please try again.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (isPublished && request.method === "GET") {
    const { error: eventError } = await supabase.from("site_events").insert({
      event_type: "skill_download",
      payload: { slug, skill: file.skillName, version: file.version },
      path: `/articles/${slug}/download`,
    });
    if (eventError) console.error("skill_download event error", eventError);
  }

  const response = NextResponse.redirect(signed.signedUrl, 302);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

function notFound() {
  return new NextResponse("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}
