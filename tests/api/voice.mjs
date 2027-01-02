import { createECDH, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import ts from "typescript";
import assert from "node:assert/strict";
import app from "../../.vercel/output/functions/__server.func/index.mjs";
const original = globalThis.fetch;
const device = "https://fcm.googleapis.com/fcm/send/fixture";
let targets = [],
  outbound = [];
const session = "22222222-1234-4234-a234-123456789abc",
  token = "v".repeat(42);
let log = [],
  alertReceipt,
  error,
  bridge,
  signed;
globalThis.fetch = async (url, opts) => {
  if (new URL(url).pathname === "/functions/v1/voice-delivery") {
    signed = new Request(url, opts);
    return bridge(signed.clone());
  }
  if (!new URL(url).pathname.startsWith("/rest/v1/rpc/")) {
    outbound.push(String(url));
    return new Response(null, { status: 201 });
  }
  const name = new URL(url).pathname.split("/").at(-1);
  log.push([name, JSON.parse(opts.body), opts.headers.Authorization]);
  if (error) return Response.json(error, { status: 400 });
  if (name === "student_voice") return Response.json({ id: "41", moderator_receipt: alertReceipt });
  if (name === "voice_moderator_delivery") return Response.json(targets);
  if (name === "review_voice")
    return Response.json({ receipt: session, answered_at: "2026-12-31T19:31:10Z" });
  if (name === "voice_test_delivery") return Response.json(targets);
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
  const probe = { action: "dispatch-test", receipt: session };
  assert.equal((await post({ ...probe, reg: "other" })).status, 400);
  assert.equal((await post({ ...probe, receipt: "invalid" })).status, 400);
  assert.deepEqual(await (await post(probe)).json(), { accepted: 1, attempted: 2, expired: 0 });
  assert.equal(log.at(-1)[0], "voice_test_delivery");
  assert.deepEqual(outbound, [device, device]);
  targets = [];
  assert.equal((await post(probe)).status, 403);
  assert.equal((await post({ action: "badge", token, session, ids: [true] })).status, 400);
  assert.equal((await post({ action: "badge", token, session, ids: ["2"] })).status, 200);
  assert.equal(log.at(-1)[1].p_message, '["2"]');
  // Run the actual Supabase handler with ephemeral signing keys and local-only service credentials.
  const source = readFileSync(
    new URL("../../supabase/functions/voice-delivery/index.ts", import.meta.url),
    "utf8",
  ).replace(
    /const publicKey =\s*"[^"]+";/,
    "const publicKey = " + JSON.stringify(process.env.VAPID_PUBLIC_KEY) + ";",
  );
  const edge = ts.transpile(source, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  });
  const deno = {
    serve(fn) {
      bridge = fn;
    },
    env: {
      get(name) {
        return name === "SUPABASE_URL" ? "https://local.invalid" : "edge-test-key";
      },
    },
  };
  new Function("Deno", edge)(deno);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  targets = [sub];
  log = [];
  const viaBridge = await (await post(reply, true)).json();
  assert.equal(viaBridge.delivered, true);
  assert.equal("receipt" in viaBridge, false);
  assert.deepEqual(log.at(-1), ["voice_delivery", { p_receipt: session }, "Bearer edge-test-key"]);
  assert.equal((await (await post(probe)).json()).accepted, 1);
  assert.equal(log.at(-1)[0], "voice_test_delivery");
  assert.deepEqual(outbound, [device, device, device, device]);
  alertReceipt = session;
  const otherDevice = "https://fcm.googleapis.com/fcm/send/moderator-2";
  targets = [sub, { ...sub, endpoint: otherDevice }];
  outbound = [];
  assert.deepEqual(
    await (await post({ ...create, endpoint: "https://example.invalid/ignored" })).json(),
    { id: "41" },
  );
  assert.deepEqual(log.at(-1), [
    "voice_moderator_delivery",
    { p_receipt: session },
    "Bearer edge-test-key",
  ]);
  assert.deepEqual(outbound.sort(), [device, otherDevice].sort());
  alertReceipt = undefined;
  assert.deepEqual(await (await post({ ...create, moderator_receipt: session })).json(), {
    id: "41",
  });
  assert.equal(outbound.length, 2);
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-fixture";
  alertReceipt = session;
  assert.deepEqual(await (await post(create)).json(), { id: "41" });
  assert.deepEqual(log.at(-1), [
    "voice_moderator_delivery",
    { p_receipt: session },
    "Bearer server-fixture",
  ]);
  assert.equal(outbound.length, 4);
  alertReceipt = undefined;
  assert.equal((await post({ action: "ack_moderation", session, token })).status, 400);
  assert.equal((await post({ action: "ack_moderation", session, token, id: "41" })).status, 200);
  assert.equal(log.at(-1)[1].p_action, "ack_moderation");
  const dispatch = { action: "dispatch-moderation", receipt: session };
  assert.equal((await post({ ...dispatch, recipient: "bad" })).status, 400);
  assert.equal((await post({ ...dispatch, receipt: "" })).status, 400);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  targets = [{ ...sub, moderator_probe: true }];
  assert.deepEqual(await (await post(dispatch)).json(), {
    probe: true,
    accepted: 1,
    attempted: 1,
    expired: 0,
  });
  assert.equal(log.at(-1)[0], "voice_moderator_delivery");
  assert.equal(outbound.length, 5);
  targets = [];
  assert.deepEqual(await (await post(dispatch)).json(), { ok: true });
  assert.equal(outbound.length, 5);
  const unsigned = new Request(signed.url, { method: "POST", body: await signed.clone().text() });
  assert.equal((await bridge(unsigned)).status, 403);
  assert.equal(
    (await bridge(new Request(signed.url, { method: "POST", headers: signed.headers, body: "{}" })))
      .status,
    403,
  );
  console.log("Student voice API passed");
} finally {
  globalThis.fetch = original;
}
