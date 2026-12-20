import { createFileRoute } from "@tanstack/react-router";
import appHtml from "../legacy/app.html?raw";
import { legacyHtmlResponse } from "../lib/legacy-html-response";

// The UNEM ISCAE platform is a single self-contained HTML application.
// It is served verbatim at "/" so the existing design, PWA and logic keep working.
export const Route = createFileRoute("/")({
  server: {
    handlers: {
      GET: () => legacyHtmlResponse(appHtml),
    },
  },
});
