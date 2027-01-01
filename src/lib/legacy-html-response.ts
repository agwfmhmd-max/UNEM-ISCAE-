/**
 * Legacy pages are static public application shells: all user-specific and
 * academic data is fetched by the browser from Supabase after the shell loads.
 * Keep the browser TTL short. Vercel can reuse the identical shell within a deployment.
 */
const shells = new Map<string, Uint8Array<ArrayBuffer>>();
const encoder = new TextEncoder();

export function legacyHtmlResponse(html: string): Response {
  // Only static imported shells. Reuse UTF-8 bytes across bursts, never a Response or user data.
  let bytes = shells.get(html);
  if (!bytes) {
    const shell = html.includes('class="mda-sign"')
      ? html.replace(/<\/head>/i, '<script src="/mda-action.js?v=2027" defer></script></head>')
      : html;
    bytes = encoder.encode(shell);
    if (shells.size < 12) shells.set(html, bytes);
  }
  return new Response(bytes, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60",
      "vercel-cdn-cache-control": "public, max-age=86400, stale-while-revalidate=300",
    },
  });
}
