import type { MetadataRoute } from "next";
import { listPublishedPosts } from "@/lib/posts/queries";
import { siteConfig } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await listPublishedPosts();

  const articles: MetadataRoute.Sitemap = posts.map((p) => ({
    url: `${siteConfig.url}/articles/${p.slug}`,
    lastModified: p.updatedAt ?? p.publishedAt ?? undefined,
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  const latest = posts[0]?.updatedAt ?? posts[0]?.publishedAt ?? undefined;
  const newestSkill = posts.find((p) => p.category === "skills");
  const latestSkill = newestSkill?.updatedAt ?? newestSkill?.publishedAt ?? undefined;

  return [
    { url: siteConfig.url, lastModified: latest, changeFrequency: "weekly", priority: 1 },
    { url: `${siteConfig.url}/articles`, lastModified: latest, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteConfig.url}/skills`, lastModified: latestSkill, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteConfig.url}/about`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${siteConfig.url}/connect`, changeFrequency: "yearly", priority: 0.5 },
    ...articles,
  ];
}
