import { createFileRoute } from "@tanstack/react-router";
import statisticsHtml from "../legacy/statistiques-reussite.html?raw";

// صفحة عامة مستقلة؛ لا تُعرض داخل بطاقة «نخبة ISCAE».
export const Route = createFileRoute("/statistiques-reussite")({
  server: {
    handlers: {
      GET: () =>
        new Response(statisticsHtml, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
          },
        }),
    },
  },
});
