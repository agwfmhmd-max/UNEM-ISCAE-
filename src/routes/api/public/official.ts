import { createFileRoute } from "@tanstack/react-router";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/unem-config";

export const Route = createFileRoute("/api/public/official")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;
        const kind = params.get("kind");
        const offset = Number(params.get("offset") || "0");
        if (
          !["results", "schedules"].includes(kind ?? "") ||
          !Number.isInteger(offset) ||
          offset < 0 ||
          offset > 10000
        ) {
          return new Response(null, { status: 400 });
        }
        const upstream = await fetch(SUPABASE_URL + "/rest/v1/rpc/official_feed", {
          method: "POST",
          headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ p_kind: kind, p_offset: offset }),
          signal: AbortSignal.timeout(6500),
        }).catch(() => null);
        if (!upstream?.ok)
          return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
        return Response.json(await upstream.json(), {
          headers: {
            "Cache-Control": "public, max-age=30",
            "Vercel-CDN-Cache-Control": "public, max-age=90, stale-while-revalidate=120",
          },
        });
      },
    },
  },
});
