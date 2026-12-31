import { createFileRoute } from "@tanstack/react-router";
import { sendPortalNotification } from "@/lib/push-send.server";

export const Route = createFileRoute("/api/public/push/send")({
  server: { handlers: { POST: ({ request }) => sendPortalNotification(request, false) } },
});
