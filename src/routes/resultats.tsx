import { createFileRoute } from "@tanstack/react-router";
import resultatsHtml from "../legacy/resultats.html?raw";
import { legacyHtmlResponse } from "../lib/legacy-html-response";

// صفحة النتائج — مسار حقيقي داخل التطبيق (يعمل عند الفتح المباشر و Refresh).
export const Route = createFileRoute("/resultats")({
  server: {
    handlers: {
      GET: () => legacyHtmlResponse(resultatsHtml),
    },
  },
});
