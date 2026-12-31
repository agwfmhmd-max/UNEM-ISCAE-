import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./unem-config";
import { readVapidEnv, sendPushNotification, type StoredPushSubscription } from "./unem-push";
import { isFcmConfigured, sendFcmNotification } from "./unem-fcm";

function reply(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store" },
  });
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function rpc(
  name: string,
  params: Record<string, unknown>,
  token = SUPABASE_ANON_KEY,
  key = SUPABASE_ANON_KEY,
) {
  return fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { apikey: key, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
}
// Device notifications only invite the owner to the authenticated inbox.
// Never put the message, identity, screenshot, or reply on a lock screen.
async function notify(receipt: string) {
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"],
    vapid = readVapidEnv(),
    android = isFcmConfigured();
  if (!key || (!vapid && !android) || !uuid.test(receipt)) return false;
  const res = await rpc("voice_delivery", { p_receipt: receipt }, key, key);
  if (!res.ok) return false;
  const targets: (StoredPushSubscription | { token: string })[] = await res.json();
  const payload = {
    title: "UNEM ISCAE · صوت الطالب",
    body: "وصلك رد جديد من المشرف. افتح رسائلك للاطلاع عليه.",
    url: "/student#feedback",
    tag: "student-voice",
  };
  const sent = await Promise.allSettled(
    targets.map(async (target) => {
      if ("token" in target)
        return android ? sendFcmNotification(target.token, payload) : "disabled";
      const endpoint = new URL(target.endpoint);
      if (
        !vapid ||
        endpoint.protocol !== "https:" ||
        endpoint.port ||
        endpoint.username ||
        endpoint.password ||
        !/^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/i.test(
          endpoint.hostname,
        )
      )
        return "disabled";
      return sendPushNotification(target, payload, vapid);
    }),
  );
  return sent.some((s) => s.status === "fulfilled" && s.value === "ok");
}
export async function handleFeedback(request: Request) {
  const bad = () => reply({ error: "invalid" }, 400);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 660000
  )
    return bad();
  const v = await request.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) return bad();
  const action = v.action;
  const id = typeof v.id === "string" && /^[1-9][0-9]{0,17}$/.test(v.id) ? v.id : null;
  const content = typeof v.message === "string" ? v.message.trim() : "";
  if (["create", "reply"].includes(action) && (!content || content.length > 2000)) return bad();
  if ((v.id != null && !id) || (["read", "image", "reply"].includes(action) && !id)) return bad();
  try {
    const staff = action === "reply";
    let result: Response;
    if (staff) {
      const auth = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i);
      if (!auth) return reply({ error: "denied" }, 403);
      // PostgREST verifies the caller's JWT. The reply is saved with the unread flag
      // before attempting optional push delivery, including when push is not configured.
      result = await rpc(
        "review_voice",
        { p_action: "reply", p_id: id, p_reply: content },
        auth[1],
      );
    } else {
      if (
        !["list", "create", "read", "image", "badge"].includes(action) ||
        typeof v.token !== "string" ||
        v.token.length < 30 ||
        v.token.length > 256 ||
        typeof v.session !== "string" ||
        !uuid.test(v.session)
      )
        return bad();
      const args: Record<string, unknown> = {
        p_action: action,
        p_token: v.token,
        p_session: v.session,
        p_id: id,
        p_unread: v.unread === true,
      };
      if (action === "create") {
        if (
          !["issue", "note", "idea"].includes(v.category) ||
          typeof v.request !== "string" ||
          !uuid.test(v.request)
        )
          return bad();
        if (
          v.image != null &&
          (typeof v.image !== "string" ||
            v.image.length > 640023 ||
            !v.image.startsWith("data:image/jpeg;base64,/9j/"))
        )
          return bad();
        Object.assign(args, {
          p_category: v.category,
          p_message: content,
          p_request: v.request,
          p_photo: v.image ?? null,
        });
      }
      result = await rpc("student_voice", args);
    }
    const data = await result.json();
    if (!result.ok) {
      if (data?.message === "voice_limit") return reply({ error: "limit" }, 429);
      if (data?.message === "already_answered") return reply({ error: "answered" }, 409);
      if ([401, 403].includes(result.status) || data?.code === "42501")
        return reply({ error: "denied" }, 403);
      if (result.status === 400) return bad();
      return reply({ error: "unavailable" }, 503);
    }
    if (!staff) return reply(data);
    if (!data?.receipt) throw Error("missing receipt");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const delivered = await Promise.race([
      notify(data.receipt).catch(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 5000);
      }),
    ]).finally(() => clearTimeout(timer));
    return reply({ ok: true, delivered, answered_at: data.answered_at });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
