import { createFileRoute } from "@tanstack/react-router";
import moyenneHtml from "../legacy/moyenne.html?raw";
import { legacyHtmlResponse } from "../lib/legacy-html-response";

// صفحة حساب المعدل — مسار حقيقي داخل التطبيق (يعمل عند الفتح المباشر و Refresh).
export const Route = createFileRoute("/moyenne")({
  server: {
    handlers: {
      GET: () => legacyHtmlResponse(moyenneHtml),
    },
  },
});
