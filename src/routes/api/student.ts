import { createFileRoute } from "@tanstack/react-router";
import { studentLevels } from "@/lib/student-levels.server";
import { studentSummary } from "@/lib/student.server";

export const Route = createFileRoute("/api/student")({
  server: {
    handlers: {
      POST: ({ request }) =>
        new URL(request.url).searchParams.get("levelsOnly") === "1"
          ? studentLevels(request)
          : studentSummary(request),
    },
  },
});
