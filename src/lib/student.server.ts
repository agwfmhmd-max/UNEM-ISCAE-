import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./unem-config";

// The registrar's results and the student directory use separate Supabase projects.
// Use the same public, read-only access as /resultats, never a service-role key.
const RESULTS_URL = "https://daqcwhcmoqnpxtnpwqil.supabase.co";
const RESULTS_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhcWN3aGNtb3FucHh0bnB3cWlsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMzY1MTMsImV4cCI6MjA5NzcxMjUxM30.xqdrGPLB_KoJ69JPvY7DhP_bTmVBaW63r2kYt_viMvo";

export function sharedRead<T>(read: () => Promise<T>, ttl: number) {
  let value: Promise<T> | undefined;
  let expires = 0;
  return () => {
    if (!value || Date.now() >= expires) {
      expires = Infinity;
      value = read().then(
        (data) => {
          expires = Date.now() + ttl;
          return data;
        },
        (error) => {
          value = undefined;
          throw error;
        },
      );
    }
    return value;
  };
}

async function readRows<T>(url: string, key: string, query: string): Promise<T[]> {
  const response = await fetch(url + "/rest/v1/" + query, {
    headers: { apikey: key, Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  // Older grade projects omit this optional table. Apply the same default publication mode as /resultats.
  if (response.status === 404 && query.startsWith("site_settings?")) {
    const missing = await response.json().catch(() => null);
    if (missing?.code === "PGRST205" || missing?.code === "42P01") return [];
  }
  if (!response.ok) throw Error("upstream unavailable");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error("invalid rows");
  return rows;
}

// Do not return uploader IDs, storage credentials or unpublished drafts.
export const publicSchedules = sharedRead(async () => {
  const rows = await readRows<Record<string, unknown>>(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    "study_schedules?is_active=eq.true&select=*&order=academic_year.desc,specialization,level,group_name",
  );
  return rows
    .filter((row) => row["is_active"] === true)
    .map((row) => {
      const {
        id,
        title,
        academic_year,
        specialization,
        level,
        group_name,
        semester,
        rows,
        file_name,
        file_url,
        updated_at,
        is_active,
      } = row;
      return {
        id,
        title,
        academic_year,
        specialization,
        level,
        group_name,
        semester,
        rows,
        file_name,
        file_url,
        updated_at,
        is_active,
      };
    });
}, 10000);

type Scope = { academic_year: string; major: string; level: string; semester: string };
type Settings = {
  display_mode?: string;
  year_scope?: string;
  single_year?: string;
  search_priority?: string;
};
type Grade = Scope & { matricule: string; moyenne: number | string | null; decision: string };
const scopeKey = (r: Scope) => JSON.stringify([r.academic_year, r.major, r.level, r.semester]);
const resultRows = <T>(query: string) => readRows<T>(RESULTS_URL, RESULTS_KEY, query);

// Only common publication settings and scope keys can be shared across requests.
const publication = sharedRead(async () => {
  const [settings, metadata] = await Promise.all([
    resultRows<Settings>("site_settings?select=*&id=eq.1&limit=1"),
    resultRows<Scope>(
      "results_metadata?select=academic_year,major,level,semester&order=created_at.desc",
    ),
  ]);
  return { settings: settings[0] || {}, metadata };
}, 15000);

async function publishedGrades(reg: string) {
  const matricule = reg.toUpperCase().replace(/\s/g, "");
  // Never store individual grades in the publication cache.
  const [{ settings, metadata }, grades] = await Promise.all([
    publication(),
    resultRows<Grade>(
      "student_results?select=matricule,academic_year,major,level,semester,moyenne,decision&matricule=eq." +
        encodeURIComponent(matricule),
    ),
  ]);
  const now = new Date();
  const janToAug = now.getUTCMonth() < 8;
  const year = now.getUTCFullYear() - Number(janToAug);
  const single = settings.year_scope === "single";
  const limitYear = single || (settings.year_scope !== "multi" && janToAug);
  const targetYear = (single && settings.single_year) || year + "-" + (year + 1);
  const mode = ["annual", "semester", "both"].includes(settings.display_mode || "")
    ? settings.display_mode
    : metadata[0]?.semester === "ANNUEL"
      ? "annual"
      : "semester";
  const published = new Map(metadata.map((m, i) => [scopeKey(m), i] as const).reverse());
  const visible = grades.filter(
    (r) =>
      r.matricule === matricule &&
      published.has(scopeKey(r)) &&
      (!limitYear || r.academic_year === targetYear) &&
      (mode === "both" || (mode === "annual") === (r.semester === "ANNUEL")),
  );
  const track = (r: Grade) => r.major + "|" + r.level;
  const latest = new Map<string, string>();
  for (const row of visible) {
    if ((latest.get(track(row)) || "") < row.academic_year)
      latest.set(track(row), row.academic_year);
  }
  const priority = (r: Grade) =>
    r.semester === "ANNUEL"
      ? settings.search_priority === "semester_first"
        ? -1
        : 99
      : Number(r.semester.match(/\d+/)?.[0] || 0);
  return visible
    .filter((r) => latest.get(track(r)) === r.academic_year)
    .sort(
      (a, b) =>
        b.level.localeCompare(a.level, "fr", { numeric: true }) ||
        (settings.search_priority === "newest_first"
          ? published.get(scopeKey(a))! - published.get(scopeKey(b))!
          : 0) ||
        priority(b) - priority(a) ||
        b.academic_year.localeCompare(a.academic_year),
    )
    .map(({ academic_year, major, level, semester, moyenne, decision }) => ({
      academic_year,
      major,
      level,
      semester,
      moyenne,
      decision,
    }));
}

function privateResponse(payload: unknown, status = 200) {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Vercel-CDN-Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

export async function studentSummary(request: Request) {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 2048
  )
    return privateResponse({}, 400);
  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body.token !== "string" ||
    body.token.length < 30 ||
    body.token.length > 256 ||
    typeof body.session !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.session) ||
    !["computer", "phone"].includes(body.device)
  )
    return privateResponse({}, 400);
  try {
    const verify = (legacy: boolean) =>
      fetch(SUPABASE_URL + "/rest/v1/rpc/" + (legacy ? "student_gate" : "student_study_status"), {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(6500),
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: "Bearer " + SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          p_token: body.token,
          ...(legacy ? { p_action: "status" } : {}),
          p_args: { session_id: body.session, device_type: body.device },
        }),
      });
    let response = await verify(false);
    // Keep the original single-level session working during a staggered rollout.
    if (response.status === 404) response = await verify(true);
    if (!response.ok) throw Error("status unavailable");
    const account = await response.json();
    const { status, error, name, reg, spec, level, enrollments } = account;
    if (error || status !== "approved" || typeof reg !== "string" || !reg || !name)
      return privateResponse({ status: status || "none", error });
    // Only student_gate determines the matricule. No client-provided ID or grade filters.
    const grades = await publishedGrades(reg).catch(() => null);
    return privateResponse({ status, name, reg, spec, level, enrollments, grades });
  } catch {
    return privateResponse({}, 503);
  }
}
