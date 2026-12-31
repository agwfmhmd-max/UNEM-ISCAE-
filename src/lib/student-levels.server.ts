import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./unem-config";

// Accept the existing student session only. Keep this endpoint independent of the grades project.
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

export async function studentLevels(request: Request) {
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
    return privateResponse({ status, reg, spec, level, enrollments });
  } catch {
    return privateResponse({}, 503);
  }
}
