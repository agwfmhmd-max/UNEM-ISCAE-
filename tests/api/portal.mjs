// Local production bundle and simulated Supabase responses. Never contacts a push provider.
import assert from "node:assert/strict";
import app from "../../.vercel/output/functions/__server.func/index.mjs";

const backup = globalThis.fetch;
process.env.VAPID_PUBLIC_KEY = "test-only";
process.env.VAPID_PRIVATE_KEY = "test-only";
let fail = false,
  authorized = true;
const calls = [],
  external = [];
const session = "12345678-a123-4123-a123-123456789abc";
const token = "x".repeat(40);
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  const key = url.pathname.split("/").at(-1);
  const body = JSON.parse(init?.body || "{}");
  calls.push([key, body]);
  if (key === "user") return Response.json({ id: "owner" });
  if (key === "get_my_role") return Response.json("user");
  if (key === "get_my_supervisor_permissions")
    return Response.json({ send_notifications: authorized });
  if (key === "portal_allowed") return Response.json(authorized);
  if (key === "mda_footer")
    return Response.json({ mode: "name", value: "", private: "not returned" });
  if (key === "student_space_photo")
    return Response.json({ reg: "I22222", avatar_data: body.p_image, private: "not returned" });
  if (key === "portal_push_batch")
    return fail ? new Response(null, { status: 500 }) : Response.json([]);
  if (key === "push_notifications_log") return new Response(null, { status: 201 });
  if (key === "save_fcm_token" || key === "portal_bind_push") return Response.json(true);
  external.push(key);
  throw Error("unexpected request");
};
const post = (path, data) =>
  app.fetch(
    new Request("http://localhost/api/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify(data),
    }),
  );
try {
  const footer = await app.fetch(new Request("http://localhost/api/public/footer"));
  assert.deepEqual(await footer.json(), { mode: "name", value: "" });
  assert.equal((await post("student-photo", { token, session: "bad" })).status, 400);
  assert.equal(
    (await post("student-photo", { token, session, image: "data:image/svg+xml,x" })).status,
    400,
  );
  const photo = await post("student-photo", { token, session, reg: "I33333" });
  assert.match(photo.headers.get("Cache-Control"), /no-store/);
  assert.deepEqual(await photo.json(), { reg: "I22222", avatar_data: null });
  const text = { title: "Local", body: "Fixture" };
  const target = "public/push/target",
    send = "public/push/send";
  for (const audience of [
    undefined,
    {},
    null,
    { level: null, spec: null },
    { level: "M1", spec: "BA" },
    { spec: "??", level: "L2" },
    { spec: "BA", level: null, extra: true },
  ]) {
    assert.equal((await post(target, { ...text, audience })).status, 400);
  }
  const data = { ...text, audience: { spec: "BA", level: "L2" } };
  assert.equal((await post(send, data)).status, 400);
  assert.equal(calls.filter(([k]) => k === "portal_push_batch").length, 0);
  assert.equal((await post(target, data)).status, 200);
  assert.deepEqual(calls.find(([k]) => k === "portal_push_batch")[1], {
    p_channel: "web",
    p_spec: "BA",
    p_level: "L2",
    p_after: null,
  });
  assert.equal(calls.at(-1)[1].audience_spec, "BA");
  fail = true;
  assert.equal((await post(target, data)).status, 503);
  assert.equal(calls.at(-1)[1].p_level, "L2");
  authorized = false;
  assert.equal((await post(target, data)).status, 403);
  assert.equal(calls.filter(([k]) => k === "portal_push_batch").length, 2);
  authorized = true;
  fail = false;
  assert.equal((await post(send, text)).status, 200);
  assert.equal(calls.at(-1)[1].audience_spec, null);
  const android = await post("public/fcm/register", {
    token: "local-android",
    student_token: token,
    session_id: session,
  });
  assert.equal((await android.json()).linked, true);
  assert.deepEqual(external, []);
  console.log(
    "PASS private photo, public footer, targeted notifications, rejection, device binding and old broadcasts",
  );
} finally {
  globalThis.fetch = backup;
}
