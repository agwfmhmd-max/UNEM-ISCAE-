import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./unem-config";
const tracks = ["BA", "FC", "IG", "TCM", "GRH", "SAE", "RT", "DI", "MASTER_FC", "MASTER_IG"];
const levels = ["L1", "L2", "L3", "M1", "M2"];
type Audience = { spec: string | null; level: string | null };
export function parseAudience(value: unknown, targeted: boolean): Audience | null {
  if (value === undefined && !targeted) return { spec: null, level: null };
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2) return null;
  const { spec, level } = value as Audience;
  if (spec !== null && !tracks.includes(spec)) return null;
  if (level !== null && !levels.includes(level)) return null;
  if (spec && level && spec.startsWith("MASTER_") !== level.startsWith("M")) return null;
  if (Boolean(spec || level) !== targeted) return null;
  return { spec, level };
}
export async function pushRecipients<T extends { id: string }>(
  channel: "web" | "android",
  token: string,
  audience: Audience,
): Promise<T[]> {
  const rows: T[] = [];
  let after: string | null = null;
  // A smaller PostgREST row cap must never silently truncate the list.
  for (;;) {
    const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/portal_push_batch", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_channel: channel,
        p_spec: audience.spec,
        p_level: audience.level,
        p_after: after,
      }),
    });
    if (!res.ok) throw Error("recipient_lookup_failed");
    const page: T[] = await res.json();
    if (!Array.isArray(page)) throw Error("bad_page");
    if (!page.length) return rows;
    for (const item of page) {
      if (!item.id || (after && item.id <= after)) throw Error("invalid_page_order");
      after = item.id;
      rows.push(item);
    }
  }
}
