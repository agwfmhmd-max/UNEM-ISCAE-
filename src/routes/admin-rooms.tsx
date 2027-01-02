import { createFileRoute } from "@tanstack/react-router";
import { adminPage } from "@/lib/admin-page.server";

export const Route = createFileRoute("/admin-rooms")({
  server: { handlers: { GET: () => adminPage("rooms") } },
});
