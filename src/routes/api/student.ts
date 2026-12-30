import { createFileRoute } from "@tanstack/react-router";
import { studentSummary } from "@/lib/student.server";

export const Route = createFileRoute("/api/student")({
  server: { handlers: { POST: ({ request }) => studentSummary(request) } },
});
