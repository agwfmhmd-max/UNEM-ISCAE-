import { createECDH, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import app from "../../.vercel/output/functions/__server.func/index.mjs";
const original = globalThis.fetch;
const device = "https://fcm.googleapis.com/fcm/send/fixture";
let targets = [],
  outbound = [];
const session = "22222222-1234-4234-a234-123456789abc",
  token = "v".repeat(42);
let log = [],
  error;
globalThis.fetch = async (url, opts) => {
  if (!new URL(url).pathname.startsWith("/rest/v1/rpc/")) {
    outbound.push(String(url));
    return new Response(null, { status: 201 });
  }
  const name = new URL(url).pathname.split("/").at(-1);
  log.push([name, JSON.parse(opts.body), opts.headers.Authorization]);
  if (error) return Response.json(error, { status: 400 });
  if (name === "student_voice") return Response.json({ id: "41" });
  if (name === "review_voice")
    return Response.json({ receipt: session, answered_at: "2026-12-31T19:31:10Z" });
  if (name === "voice_delivery") return Response.json(targets);
  throw Error("unexpected destination");
};
const post = (data, staff = false) =>
  app.fetch(
    new Request("http://localhost/api/feedback", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(staff ? { Authorization: "Bearer staff-test" } : {}),
      },
      body: JSON.stringify(data),
    }),
  );
try {
  const create = {
    action: "create",
    session,
    token,
    category: "idea",
    message: "اقتراح",
    request: session,
    reg: "other",
  };
  const reply = { action: "reply", message: "شكرا", id: "41", reg: "other" };
  assert.equal((await post(reply)).status, 403);
  assert.equal((await post({ ...create, image: "data:image/svg+xml,fake" })).status, 400);
  assert.equal((await post({ ...create, message: " " })).status, 400);
  assert.equal((await post({ ...create, session: null })).status, 400);
  assert.equal((await post({ ...reply, id: "0" }, true)).status, 400);
  assert.equal(log.length, 0);
  const result = await post(create);
  assert.match(result.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(await result.json(), { id: "41" });
  assert.equal(log[0][0], "student_voice");
  assert.equal(log[0][1].p_token, token);
  assert.equal("reg" in log[0][1], false);
  error = { code: "42501" };
  assert.equal((await post(reply, true)).status, 403);
  error = { message: "already_answered" };
  assert.equal((await post(reply, true)).status, 409);
  error = { message: "voice_limit" };
  assert.equal((await post(create)).status, 429);
  error = null;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  log = [];
  const body = await (await post(reply, true)).json();
  assert.equal(body.ok, true);
  assert.equal(body.delivered, false);
  assert.equal("receipt" in body, false);
  assert.deepEqual(log, [
    ["review_voice", { p_action: "reply", p_id: "41", p_reply: "شكرا" }, "Bearer staff-test"],
  ]);
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-fixture";
  process.env.VAPID_PUBLIC_KEY = process.env.VAPID_PRIVATE_KEY = "test-only";
  log = [];
  assert.equal((await (await post(reply, true)).json()).ok, true);
  assert.deepEqual(
    log.map((row) => row[0]),
    ["review_voice", "voice_delivery"],
  );
  assert.deepEqual(log[1].slice(1), [{ p_receipt: session }, "Bearer server-fixture"]);
  // Exercise the existing Web Push sender with ephemeral keys and a simulated provider.
  const server = createECDH("prime256v1"),
    client = createECDH("prime256v1");
  process.env.VAPID_PUBLIC_KEY = server.generateKeys().toString("base64url");
  process.env.VAPID_PRIVATE_KEY = server.getPrivateKey().toString("base64url");
  const sub = {
    endpoint: device,
    p256dh: client.generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
  targets = [sub, { ...sub, endpoint: "https://example.invalid/other" }];
  assert.equal(
    (await (await post({ ...reply, endpoint: "https://example.invalid/ignored" }, true)).json())
      .delivered,
    true,
  );
  assert.deepEqual(outbound, [device]);
  console.log("Student voice API passed");
} finally {
  globalThis.fetch = original;
}
