import { createFileRoute } from "@tanstack/react-router";
import emploisHtml from "../legacy/emplois.html?raw";
import { legacyHtmlResponse } from "../lib/legacy-html-response";

// صفحة الجداول الدراسية — مسار مستقل مثل /resultats و /moyenne.
export const Route = createFileRoute("/emplois")({
  server: {
    handlers: {
      GET: () => legacyHtmlResponse(emploisHtml),
    },
  },
});
