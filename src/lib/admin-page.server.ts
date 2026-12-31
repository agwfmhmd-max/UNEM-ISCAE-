import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./unem-config";

// Only the existing public browser configuration goes into the empty shell.
// The database independently checks the exact privilege of each RPC.
export function adminPage(page: "logins" | "rooms" | "footer" | "feedback") {
  const html = `<!doctype html>
<html lang="ar" dir="rtl"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0f5132"><title>UNEM ISCAE</title>
<link rel="stylesheet" href="/admin-page.css?v=2027">
<link rel="icon" href="/icon-192.png">
<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script type="module" src="/admin-page.js?v=2027-voice2"></script>
</head><body data-page="${page}" data-url="${SUPABASE_URL}" data-anon="${SUPABASE_ANON_KEY}">
<header><nav><a href="/"><img width="38" height="38" src="/icon-192.png" alt="">UNEM ISCAE</a>
<a id="home" href="/">الرئيسية</a><button type="button" id="language">FR</button></nav></header>
<main><p id="state" role="status">جارٍ التحقق من الصلاحيات…</p><section id="panel" hidden></section></main>
</body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Vercel-CDN-Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    },
  });
}
