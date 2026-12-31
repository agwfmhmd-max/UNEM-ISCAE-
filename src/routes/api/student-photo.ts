import { createFileRoute } from "@tanstack/react-router";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/unem-config";

function reply(payload: unknown, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store" },
  });
}
export const Route = createFileRoute("/api/student-photo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (
          !request.headers.get("content-type")?.startsWith("application/json") ||
          Number(request.headers.get("content-length")) > 122000
        )
          return reply({}, 400);
        const body = await request.json().catch(() => null);
        if (
          !body ||
          typeof body.token !== "string" ||
          body.token.length < 30 ||
          body.token.length > 256 ||
          typeof body.session !== "string" ||
          !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.session) ||
          (body.image !== undefined &&
            (typeof body.image !== "string" ||
              body.image.length > 120000 ||
              (body.image !== "" && !body.image.startsWith("data:image/jpeg;base64,/9j/"))))
        )
          return reply({}, 400);
        try {
          const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/student_space_photo", {
            method: "POST",
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
            headers: {
              "Content-Type": "application/json",
              apikey: SUPABASE_ANON_KEY,
              Authorization: "Bearer " + SUPABASE_ANON_KEY,
            },
            body: JSON.stringify({
              p_token: body.token,
              p_session: body.session,
              p_image: body.image ?? null,
            }),
          });
          if (!res.ok) return reply({}, res.status === 403 ? 403 : 503);
          const { reg, avatar_data } = await res.json();
          return reply({ reg, avatar_data });
        } catch {
          return reply({}, 503);
        }
      },
    },
  },
});
