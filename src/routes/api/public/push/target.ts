import { createFileRoute } from "@tanstack/react-router";
import { sendPortalNotification } from "@/lib/push-send.server";

export const Route = createFileRoute("/api/public/push/target")({
  server: { handlers: { POST: ({ request }) => sendPortalNotification(request, true) } },
});
