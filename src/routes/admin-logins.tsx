import { createFileRoute } from "@tanstack/react-router";
import { adminPage } from "@/lib/admin-page.server";

export const Route = createFileRoute("/admin-logins")({
  server: { handlers: { GET: () => adminPage("logins") } },
});
