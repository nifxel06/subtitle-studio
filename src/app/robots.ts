import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/appMeta";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/studio", "/tools", "/convert"],
      disallow: ["/api/", "/auth/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
