import { createFileRoute } from "@tanstack/react-router";
import { publicSchedules } from "@/lib/student.server";

// publicSchedules already coalesces database reads. Serialize each snapshot once,
// keeping the same expiry and allowing collection as soon as its source is replaced.
const snapshots = new WeakMap<object, Uint8Array<ArrayBuffer>>();
const encoder = new TextEncoder();

export const Route = createFileRoute("/api/public/schedules")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const data = await publicSchedules();
          let bytes = snapshots.get(data);
          if (!bytes) {
            bytes = encoder.encode(JSON.stringify(data));
            snapshots.set(data, bytes);
          }
          return new Response(bytes, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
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
