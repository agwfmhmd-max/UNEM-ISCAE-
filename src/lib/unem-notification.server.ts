import { SUPABASE_URL } from "./unem-config";

type NotificationRoutine =
  | "community_activity_push_targets"
  | "community_mention_push_targets"
  | "community_push_test_targets"
  | "community_prune_push";

/** This module is server-only. Never accept a function name or destination from a request. */
export async function notificationRpc<T>(
  routine: NotificationRoutine,
  args: Record<string, unknown>,
): Promise<T | null> {
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!key) return null;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${routine}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
    redirect: "error",
    signal: AbortSignal.timeout(9500),
  }).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}
