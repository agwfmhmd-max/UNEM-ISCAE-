import { createFileRoute } from "@tanstack/react-router";
import html from "../legacy/community.html?raw";
import { legacyHtmlResponse } from "../lib/legacy-html-response";

export const Route = createFileRoute("/community")({
  server: {
    handlers: {
      GET: () => {
        const response = legacyHtmlResponse(html);
        response.headers.set("X-Robots-Tag", "noindex, nofollow");
        response.headers.set("Referrer-Policy", "same-origin");
        return response;
      },
    },
  },
});
