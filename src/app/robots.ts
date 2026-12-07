// robots.txt (17): páginas públicas liberadas; conector, OAuth, convite, entrada e API fora.
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/mcp", "/oauth/", "/convite/", "/entrar", "/sair", "/.well-known/"] },
    sitemap: `${site}/sitemap.xml`,
  };
}
