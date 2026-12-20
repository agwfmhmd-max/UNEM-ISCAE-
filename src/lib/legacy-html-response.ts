/**
 * Legacy pages are static public application shells: all user-specific and
 * academic data is fetched by the browser from Supabase after the shell loads.
 * Keep browser caching short while allowing Vercel's CDN to absorb repeat hits.
 */
export function legacyHtmlResponse(html: string): Response {
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60",
      "vercel-cdn-cache-control": "public, max-age=300, stale-while-revalidate=300",
    },
  });
}
