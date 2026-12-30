import { createFileRoute } from "@tanstack/react-router";
import { publicSchedules } from "@/lib/student.server";

export const Route = createFileRoute("/api/public/schedules")({
  server: {
    handlers: {
      GET: async () => {
        try {
          return Response.json(await publicSchedules(), {
            headers: {
              "Cache-Control": "public, max-age=10",
              "Vercel-CDN-Cache-Control": "public, max-age=30, stale-while-revalidate=30",
            },
          });
        } catch {
          return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
