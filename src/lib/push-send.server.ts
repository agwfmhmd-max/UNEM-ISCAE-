import { parseAudience, pushRecipients } from "./push-audience.server";
import { authenticateCaller, bearerToken, json } from "@/lib/unem-server";
import { readVapidEnv, sendPushNotification, type StoredPushSubscription } from "@/lib/unem-push";
import { isFcmConfigured, sendFcmNotification, type FcmTokenRow } from "@/lib/unem-fcm";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/unem-config";

const MAX_TITLE = 120;
const MAX_BODY = 500;
const CONCURRENCY = 25;
type PushPayload = { title: string; body: string; url?: string };
type DeliveryResult = { delivered: number; failed: number; goneIds: string[] };

async function deleteSubscriptions(ids: string[], token: string): Promise<void> {
  if (ids.length === 0) return;
  const filter = ids.map((id) => `"${id}"`).join(",");
  await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?id=in.(${filter})`, {
    method: "DELETE",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      Prefer: "return=minimal",
    },
  }).catch(() => null);
}

async function deleteFcmTokens(ids: string[], token: string): Promise<void> {
  if (ids.length === 0) return;
  const filter = ids.map((id) => `"${id}"`).join(",");
  await fetch(`${SUPABASE_URL}/rest/v1/fcm_tokens?id=in.(${filter})`, {
    method: "DELETE",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      Prefer: "return=minimal",
    },
  }).catch(() => null);
}

async function logNotification(
  row: {
    title: string;
    body: string;
    link_url: string | null;
    sent_by: string;
    audience_spec: string | null;
    audience_level: string | null;
    recipients: number;
    delivered: number;
    failed: number;
    expired: number;
  },
  token: string,
): Promise<void> {
  await fetch(`${SUPABASE_URL}/rest/v1/push_notifications_log`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(row),
  }).catch(() => null);
}

/** يرسل Web Push على مجموعات صغيرة لتفادي إغراق الشبكة بعدد كبير من الطلبات المتوازية. */
async function sendWebPushInBatches(
  subs: StoredPushSubscription[],
  payload: PushPayload,
  vapid: NonNullable<ReturnType<typeof readVapidEnv>>,
): Promise<DeliveryResult> {
  let delivered = 0;
  let failed = 0;
  const goneIds: string[] = [];

  for (let i = 0; i < subs.length; i += CONCURRENCY) {
    const batch = subs.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (sub) => ({ sub, outcome: await sendPushNotification(sub, payload, vapid) })),
    );
    for (const { sub, outcome } of results) {
      if (outcome === "ok") delivered += 1;
      else if (outcome === "gone") goneIds.push(sub.id);
      else failed += 1;
    }
  }

  return { delivered, failed, goneIds };
}

/** يرسل رسائل FCM إلى أجهزة Android المسجلة، ويحذف الرموز التي أبلغت Firebase أنها انتهت. */
async function sendFcmInBatches(
  tokens: FcmTokenRow[],
  payload: PushPayload,
): Promise<DeliveryResult> {
  let delivered = 0;
  let failed = 0;
  const goneIds: string[] = [];

  for (let i = 0; i < tokens.length; i += CONCURRENCY) {
    const batch = tokens.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (row) => ({ row, outcome: await sendFcmNotification(row.token, payload) })),
    );
    for (const { row, outcome } of results) {
      if (outcome === "ok") delivered += 1;
      else if (outcome === "gone") goneIds.push(row.id);
      else failed += 1;
    }
  }

  return { delivered, failed, goneIds };
}

export async function sendPortalNotification(request: Request, targeted: boolean) {
  const auth = await authenticateCaller(request);
  if ("error" in auth) return auth.error;
  const { caller } = auth;

  const token = bearerToken(request);
  if (!token) return json({ error: "جلسة غير صالحة." }, 401);
  if (caller.role !== "admin") {
    const check = await fetch(SUPABASE_URL + "/rest/v1/rpc/portal_allowed", {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_right: "send_notifications" }),
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    if (!check?.ok || (await check.json().catch(() => false)) !== true)
      return json({ error: "ليس لديك إذن إرسال الإشعارات." }, 403);
  }
  const vapid = readVapidEnv();
  const fcmConfigured = isFcmConfigured();
  if (!vapid && !fcmConfigured) {
    return json(
      {
        error: "❌ إعدادات الإشعارات غير مكتملة: أضف VAPID أو إعدادات Firebase FCM على الخادم.",
      },
      500,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "❌ طلب غير صالح." }, 400);
  }

  if (
    !body ||
    typeof body !== "object" ||
    Object.keys(body).some((k) => !["title", "body", "url", "audience"].includes(k))
  )
    return json({ error: "طلب غير صالح." }, 400);
  const audience = parseAudience(body["audience"], targeted);
  if (!audience) return json({ error: "تحقق من التخصص والمستوى. لم يُرسل أي إشعار." }, 400);
  const title = String(body["title"] ?? "")
    .trim()
    .slice(0, MAX_TITLE);
  const message = String(body["body"] ?? "")
    .trim()
    .slice(0, MAX_BODY);
  const rawUrl = String(body["url"] ?? "").trim();

  if (!title) return json({ error: "❌ عنوان الإشعار مطلوب." }, 400);
  if (!message) return json({ error: "❌ نص الإشعار مطلوب." }, 400);
  if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
    return json({ error: "❌ الرابط غير صالح (يجب أن يبدأ بـ https://)." }, 400);
  }
  const url = rawUrl || undefined;
  const payload = { title, body: message, ...(url ? { url } : {}) };

  let subs: StoredPushSubscription[], fcmTokens: FcmTokenRow[];
  // Resolve all pages before sending anything. A failed lookup never becomes a broadcast.
  try {
    [subs, fcmTokens] = await Promise.all([
      vapid ? pushRecipients<StoredPushSubscription>("web", token, audience) : [],
      fcmConfigured ? pushRecipients<FcmTokenRow>("android", token, audience) : [],
    ]);
  } catch {
    return json({ error: "تعذّر تحديد المستلمين. لم يُرسل أي إشعار." }, 503);
  }
  if (subs.length === 0 && fcmTokens.length === 0) {
    await logNotification(
      {
        title,
        body: message,
        link_url: url ?? null,
        sent_by: caller.userId,
        audience_spec: audience.spec,
        audience_level: audience.level,
        recipients: 0,
        delivered: 0,
        failed: 0,
        expired: 0,
      },
      token,
    );
    return json({
      success: true,
      total: 0,
      delivered: 0,
      failed: 0,
      web_delivered: 0,
      fcm_delivered: 0,
      fcm_configured: fcmConfigured,
      message: "لا توجد أجهزة مشتركة مطابقة لهذا الاختيار.",
    });
  }

  const webResult = vapid
    ? await sendWebPushInBatches(subs, payload, vapid)
    : { delivered: 0, failed: 0, goneIds: [] };
  const fcmResult = fcmConfigured
    ? await sendFcmInBatches(fcmTokens, payload)
    : { delivered: 0, failed: 0, goneIds: [] };

  for (let i = 0; i < webResult.goneIds.length; i += 80)
    await deleteSubscriptions(webResult.goneIds.slice(i, i + 80), token);
  for (let i = 0; i < fcmResult.goneIds.length; i += 80)
    await deleteFcmTokens(fcmResult.goneIds.slice(i, i + 80), token);

  const delivered = webResult.delivered + fcmResult.delivered;
  const failed = webResult.failed + fcmResult.failed;
  const expired = webResult.goneIds.length + fcmResult.goneIds.length;
  const total = subs.length + fcmTokens.length;
  await logNotification(
    {
      title,
      body: message,
      link_url: url ?? null,
      sent_by: caller.userId,
      audience_spec: audience.spec,
      audience_level: audience.level,
      recipients: total,
      delivered,
      failed,
      expired,
    },
    token,
  );

  return json({
    success: true,
    total,
    delivered,
    failed,
    expired,
    web_expired: webResult.goneIds.length,
    fcm_expired: fcmResult.goneIds.length,
    web_delivered: webResult.delivered,
    fcm_delivered: fcmResult.delivered,
    fcm_configured: fcmConfigured,
    cleaned: webResult.goneIds.length + fcmResult.goneIds.length,
  });
}
