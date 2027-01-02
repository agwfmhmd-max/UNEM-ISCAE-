// Run after NITRO_PRESET=vercel pnpm build. No connections to the real projects.
import assert from "node:assert/strict";
import app from "../../.vercel/output/functions/__server.func/index.mjs";

const grade = {
  major: "BA",
  level: "L3",
  academic_year: "2026-2027",
  semester: "S5",
  moyenne: 14.25,
  decision: "Admis",
};
const session = "12345678-a123-4123-a123-123456789abc";
const first = "a".repeat(40),
  second = "b".repeat(40);
const counts = { status: 0, settings: 0, metadata: 0, grades: 0, schedules: 0 };
const account = {
  status: "approved",
  name: "Etudiant Exemple",
  reg: "I21001",
  spec: "BA",
  level: "L3",
};
let outage = false,
  legacy = false;
const pair = [
  { spec: "BA", level: "L3" },
  { spec: "BA", level: "L2" },
];
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  const name = url.pathname.split("/").pop();
  if (name === "student_study_status" || name === "student_gate") {
    if (legacy && name === "student_study_status") return new Response(null, { status: 404 });
    counts.status++;
    const b = JSON.parse(init.body);
    assert.equal(b.p_action, name === "student_gate" ? "status" : undefined);
    assert.deepEqual(b.p_args, { session_id: session, device_type: "phone" });
    if (b.p_token === first)
      return Response.json(legacy ? account : { ...account, enrollments: pair });
    if (b.p_token === second) return Response.json({ ...account, reg: "I21002" });
    return Response.json({ status: "pending" });
  }
  if (name === "site_settings") {
    counts.settings++;
    return Response.json([
      { year_scope: "single", single_year: "2026-2027", display_mode: "semester" },
    ]);
  }
  if (name === "results_metadata") {
    counts.metadata++;
    return Response.json([
      grade,
      { ...grade, semester: "ANNUEL" },
      { ...grade, academic_year: "2025-2026" },
    ]);
  }
  if (name === "student_results") {
    counts.grades++;
    assert.equal(init.cache, "no-store");
    if (outage) return new Response(null, { status: 503 });
    const reg = url.searchParams.get("matricule");
    assert.ok(["eq.I21001", "eq.I21002"].includes(reg));
    const own = { ...grade, matricule: reg.slice(3), moyenne: reg === "eq.I21001" ? 14.25 : 0 };
    return Response.json([
      own,
      { ...own, matricule: "I21003" },
      { ...own, semester: "ANNUEL" },
      { ...own, semester: "S6" },
      { ...own, academic_year: "2025-2026" },
    ]);
  }
  if (name === "study_schedules") {
    counts.schedules++;
    assert.equal(url.searchParams.get("is_active"), "eq.true");
    return Response.json([
      { id: "test", is_active: true, uploaded_by: "staff" },
      { id: "hidden", is_active: false },
    ]);
  }
  throw Error("Unexpected network request");
};
const post = async (token, levelsOnly=false) => {
  const response = await app.fetch(
    new Request("http://localhost/api/student" + (levelsOnly ? "?levelsOnly=1" : ""), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        session,
        device: "phone",
        reg: "I99999",
        enrollments: [{ spec: "FC", level: "L1" }],
      }),
    }),
  );
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return { status: response.status, body: await response.json() };
};
try {
  assert.equal((await post("invalid")).status, 400);
  assert.equal(counts.status, 0);
  assert.deepEqual((await post("p".repeat(40))).body, { status: "pending" });
  assert.equal(counts.grades, 0);
  const batch = await Promise.all(
    Array.from({ length: 50 }, (_, i) => post(i % 2 ? first : second)),
  );
  batch.forEach(({ body, status }, i) => {
    assert.equal(status, 200);
    assert.deepEqual(body.grades, [{ ...grade, moyenne: i % 2 ? 14.25 : 0 }]);
    assert.equal(body.reg, i % 2 ? "I21001" : "I21002");
    assert.ok(!body.token);
    assert.deepEqual(body.enrollments, i % 2 ? pair : undefined);
  });
  assert.equal(counts.status, 51);
  assert.equal(counts.grades, 50);
  assert.equal(counts.metadata, 1);
  assert.equal(counts.settings, 1);
  const lookup = await post(first,true);
  assert.deepEqual(lookup.body, {status:"approved",reg:"I21001",spec:"BA",level:"L3",enrollments:pair});
  assert.equal((await post("invalid",true)).status,400);
  assert.equal(counts.grades,50);
  legacy = true;
  assert.equal((await post(first)).body.level, "L3");
  legacy = false;
  outage = true;
  const unavailable = (await post(first)).body;
  assert.equal(unavailable.grades, null);
  assert.equal(unavailable.spec, "BA");
  await Promise.all(
    Array.from({ length: 100 }, async () => {
      const r = await app.fetch(new Request("http://localhost/api/public/schedules"));
      assert.match(r.headers.get("cache-control"), /public/);
      assert.deepEqual(await r.json(), [{ id: "test", is_active: true }]);
    }),
  );
  assert.equal(counts.schedules, 1);
  console.log("PASS isolated accounts, publication filters, availability, shared reads", counts);
} finally {
  globalThis.fetch = original;
}
