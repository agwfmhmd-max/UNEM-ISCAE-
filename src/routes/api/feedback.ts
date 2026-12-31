import { createFileRoute } from "@tanstack/react-router";
import { handleFeedback } from "@/lib/feedback.server";
export const Route = createFileRoute("/api/feedback")({
  server: { handlers: { POST: ({ request }) => handleFeedback(request) } },
});
