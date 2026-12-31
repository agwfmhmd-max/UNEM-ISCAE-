import { createFileRoute } from "@tanstack/react-router";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/unem-config";

let pending: Promise<unknown> | undefined;
async function read() {
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/mda_footer", {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: "Bearer " + SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    },
    body: "{}",
    signal: AbortSignal.timeout(3500),
  });
  if (!r.ok) throw Error();
  const { mode, value } = await r.json();
  return { mode, value };
}
export const Route = createFileRoute("/api/public/footer")({
  server: {
    handlers: {
      GET: async () => {
        try {
          pending ??= read().finally(() => {
            pending = undefined;
          });
          return Response.json(await pending, {
            headers: {
              "Cache-Control": "public, max-age=10",
              "Vercel-CDN-Cache-Control": "public, max-age=15",
            },
          });
        } catch {
          return Response.json(
            { mode: "name", value: "" },
            { headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
