import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Auth-gated and transactional surfaces — keep out of the index.
      // Skill downloads too: crawlers following them would inflate the
      // download counts and fetch zips nobody asked for.
      disallow: [
        "/admin",
        "/login",
        "/auth",
        "/subscribe/confirm",
        "/subscribe/unsubscribe",
        "/articles/*/download",
      ],
    },
    sitemap: `${siteConfig.url}/sitemap.xml`,
    host: siteConfig.url,
  };
}
