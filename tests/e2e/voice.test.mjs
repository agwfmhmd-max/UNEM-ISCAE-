import fs from "node:fs";
import path from "node:path";
import { newPage, read, ROOT, suite } from "./helpers.mjs";
import { SUPABASE_STUB } from "./load-app.mjs";
export default async function run() {
  const { check, eq, done } = suite("صوت الطالب");
  const p = await newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    deviceScaleFactor: process.env.VOICE_PREVIEW ? 3 : 1,
  });
  p.setDefaultTimeout(7500);
  const account = {
    status: "approved",
    name: "طالب تجريبي",
    reg: "I20270",
    spec: "BA",
    level: "L3",
  };
  const url = "http://localhost",
    go = (part) => p.goto(url + part, { waitUntil: "domcontentloaded" });
  const inbox = [],
    calls = [];
  let photo = null,
    authorized = false,
    main = false,
    hidden = false,
    moderation = null,
    deviceState,
    staffReads = 0;
  const shell = read("src/lib/admin-page.server.ts")
    .match(/<!doctype html>[\s\S]*?<\/html>/)[0]
    .replace(/data-page="[^"]+"/, 'data-page="feedback"');
  await p.addInitScript((a) => {
    if (location.search.includes("guest")) sessionStorage.unem_guest = "1";
    if (location.pathname === "/student") {
      localStorage.unem_student = JSON.stringify({ ...a, ts: Date.now() });
      localStorage.unem_community_token = "a".repeat(64);
    }
  }, account);
  await p.route("**/*", async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      key = u.pathname;
    const json = (body) =>
      r.fulfill({ json: body, headers: { "access-control-allow-origin": "*" } });
    if (u.href.includes("supabase-js"))
      return r.fulfill({
        contentType: "application/javascript",
        body:
          new URL(req.frame().url()).pathname !== "/admin-feedback"
            ? SUPABASE_STUB
            : 'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:"staff",user:{id:"x"}}}}),onAuthStateChange(fn){window.doLogout=()=>fn("SIGNED_OUT",null)}},rpc:async(name,args)=>({data:await (await fetch("/fixture/"+name,{method:"POST",body:JSON.stringify(args||{})})).json()})})}',
      });
    if (key === "/fixture/get_my_role") return json(main ? "admin" : "user");
    if (key === "/fixture/student_owner" && main) {
      const args = req.postDataJSON();
      if (args.p_action !== "delete_voice") return json({});
      const index = inbox.findIndex((m) => m.id === args.p_args.id);
      if (index >= 0) inbox.splice(index, 1);
      return json({ deleted: index >= 0 });
    }
    if (key === "/fixture/can_review_voice") return json(authorized);
    if (key === "/fixture/review_voice") {
      staffReads++;
      const a = req.postDataJSON();
      if (a.p_action === "visible") return json(inbox.map((m) => m.id));
      if (a.p_action === "image") return json({ image: photo });
      return json(inbox.filter((row) => !a.p_category || a.p_category === row.category));
    }
    if (key.endsWith("/rpc/student_gate")) return json(account);
    if (key.startsWith("/rest/")) return json([]);
    if (u.origin !== url) return r.abort();
    if (key === "/admin-feedback")
      return r.fulfill({ contentType: "text/html; charset=utf-8", body: shell });
    if (["/", "/student"].includes(key))
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: read("src/legacy/" + (key === "/" ? "app" : "student") + ".html"),
      });
    if (key === "/api/student") return json({ ...account, grades: [] });
    if (key === "/api/feedback") {
      const a = req.postDataJSON();
      calls.push(a.action);
      if (a.action === "reply") {
        if (req.headers().authorization !== "Bearer staff" || a.id !== "5")
          return r.fulfill({ status: 403, body: "" });
        Object.assign(inbox[0], { answer: a.message, answered_at: "2026-12-31T19:47:00Z" });
        return json({ ok: true, delivered: false, answered_at: inbox[0].answered_at });
      }
      if (hidden || !a.token || !a.session) return r.fulfill({ status: 403, body: "" });
      if (a.action === "create") {
        photo = a.image;
        inbox.unshift({
          ...account,
          id: String(5 + inbox.length),
          category: a.category,
          message: a.message,
          sent_at: "2026-12-31T19:32:00Z",
          has_photo: !!photo,
        });
        return json({ id: "5" });
      }
      if (a.action === "list") return json(inbox);
      if (a.action === "ack_moderation" && a.id === moderation?.latest) {
        moderation = null;
        return json({ ok: true });
      }
      if (a.action === "read") inbox[0].seen_at = "2026-12-31T19:48:00Z";
      return json({
        moderator_device: deviceState,
        moderation,
        visible: inbox.map((m) => m.id),
        unread: inbox.filter((row) => row.answer && !row.seen_at).length,
      });
    }
    if (key.startsWith("/api/")) return json([]);
    const file = path.join(ROOT, "public", key);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.abort();
  });
  const shot = async (name) => {
    if (process.env.VOICE_PREVIEW) {
      await p.evaluate(() => {
        document.activeElement.blur();
        return document.fonts.ready;
      });
      await p
        .locator("#student-voice")
        .screenshot({ path: path.join(process.env.VOICE_PREVIEW, name + ".png") });
    }
  };
  try {
    await go("/?guest");
    await p.waitForLoadState("load");
    check(
      "الضيف لا يحصل على الخدمة أو بياناتها",
      !(await p.locator("#voice-open").count()) && !calls.length,
    );
    await go("/student");
    await p.click("#voice-open");
    await p.click("#student-voice label:has(input[value=idea]) span");
    const content = "أقترح إضافة تذكير قبل موعد الامتحان.";
    await p.fill("#student-voice textarea", content);
    await shot("voiceShot");
    await p.setInputFiles("#student-voice input[type=file]", {
      name: "bad.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from("<svg/>"),
    });
    await p.waitForSelector("#student-voice .sv-status:not(:empty)");
    check("رفض ملف غير مدعوم", (await p.innerText("#student-voice .sv-status")).includes("JPG"));
    await p.setInputFiles(
      "#student-voice input[type=file]",
      path.join(ROOT, "public/legacy/app/img/unem-logo-192.png"),
    );
    await p.waitForSelector("#student-voice img.sv-attachment:visible");
    await p.click("#student-voice button[type=submit]");
    await p.waitForSelector(".sv-message");
    check(
      "إرسال النص مع صورة مضغوطة",
      inbox[0].category === "idea" &&
        inbox[0].message === content &&
        photo.startsWith("data:image/jpeg;base64,/9j/"),
    );
    await go("/admin-feedback");
    await p.waitForFunction(() => document.querySelector("#state")?.textContent.includes("مخصّصة"));
    eq("مشرف دون تفويض لا يقرأ الرسائل", staffReads, 0);
    authorized = true;
    await go("/admin-feedback");
    await p.waitForSelector(".sv-message");
    eq("لا يظهر الحذف للمشرف المفوض", await p.locator(".sv-danger").count(), 0);
    const card = await p.innerText(".sv-message");
    check(
      "اسم الطالب ورقمه ووقت الإرسال والمحتوى",
      [account.name, account.reg, "19:32", content].every((x) => card.includes(x)),
      card,
    );
    await p.selectOption(".sv-flex select:last-of-type", "issue");
    await p.waitForSelector(".sv-message", { state: "detached" });
    await p.selectOption(".sv-flex select:last-of-type", "idea");
    await p.click(".sv-message .sv-minor");
    await p.waitForSelector("img.sv-attachment:visible");
    check(
      "قراءة الصورة عند الطلب فقط",
      await p.locator("img.sv-attachment").evaluate((i) => i.naturalWidth > 0),
    );
    const answer = "شكرًا لاقتراحك، سنناقشه في الاجتماع القادم.";
    await p.fill("textarea", answer);
    await p.click('button[type="submit"]');
    await p.waitForSelector(".sv-answer");
    eq("رد المشرف موجه للرسالة", inbox[0].answer, answer);
    await p.evaluate(() => window.doLogout());
    eq("إزالة تفاصيل المرسل بعد خروج المشرف", await p.locator(".sv-message").count(), 0);
    await go("/");
    await p.waitForSelector("#voice-open strong:visible");
    check("شارة الرد على الصفحة الرئيسية", (await p.innerText("#voice-open")).includes("1"));
    await go("/student#feedback");
    await p.click(".sv-message .sv-action");
    await p.waitForSelector(".sv-answer");
    check(
      "فتح الإشعار وقراءة الرد الخاص ثم تصفير العداد",
      !!inbox[0].seen_at && (await p.innerText(".sv-answer .sv-text")) === answer,
    );
    await shot("voiceAnswer");
    await p.click(".sv-close");
    await p.waitForSelector("#voice-open strong", { state: "hidden" });
    await p.evaluate(() => {
      localStorage.unem_lang = "fr";
      localStorage.unem_theme = "dark";
    });
    await p.setViewportSize({ width: 320, height: 670 });
    await go("/student");
    await p.click("#voice-open");
    await p.waitForSelector("#student-voice form:visible");
    check(
      "واجهة فرنسية على هاتف صغير",
      (await p.innerText("#sv-title")).includes("Voix") &&
        (await p.locator("#student-voice").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)),
    );
    await p.fill("#student-voice textarea", "Un message sans photo");
    await p.click("#student-voice button[type=submit]");
    await p.waitForSelector(".sv-message");
    check("إرسال مشكلة دون صورة", inbox[0].category === "issue" && !inbox[0].has_photo);
    await p.evaluate(() => {
      localStorage.removeItem("unem_student_session_id");
      window.dispatchEvent(new Event("storage"));
    });
    eq("تنظيف النافذة عند انتهاء الجلسة", await p.locator("#voice-open,#student-voice").count(), 0);
    main = true;
    await go("/admin-feedback");
    await p.waitForSelector(".sv-danger");
    p.once("dialog", (d) => d.accept());
    await p.click(".sv-message:last-child .sv-danger");
    await p.waitForFunction(() => document.querySelectorAll(".sv-message").length === 1);
    check("حذف الرسالة المحددة فقط عند المشرف الرئيسي", inbox.length === 1 && inbox[0].id === "6");
    await go("/student#feedback");
    await p.waitForSelector(".sv-message");
    eq("اختفاء الرد المحذوف عند الطالب", await p.locator(".sv-answer").count(), 0);
    inbox.length = 0;
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await p.waitForSelector(".sv-message", { state: "detached" });
    eq("تحديث صندوق مفتوح بعد الحذف لدى الجميع", await p.locator(".sv-message").count(), 0);
    moderation = { count: 2, at: "2026-12-31T22:30:00Z", latest: "54" };
    deviceState = false;
    await go("/#voice-alerts");
    await p.waitForSelector("#student-voice .sv-moderation:visible");
    check(
      "إشعار المشرف يفتح عدد الرسائل بلا محتوى خاص",
      (await p.innerText(".sv-moderation")).includes("2") &&
        !(await p.innerText(".sv-moderation")).includes(content) &&
        !(await p.locator(".sv-moderation a").count()),
    );
    await p.click(".sv-moderation button");
    await p.waitForSelector(".sv-moderation", { state: "hidden" });
    eq("إقرار تنبيه المشرف منفصل عن قراءة الرد", moderation, null);
    eq(
      "تفعيل إشعار الجهاز متاح للمشرف غير المرتبط",
      await p.locator("#voice-device-enable").count(),
      1,
    );
    deviceState = true;
    await go("/student?linked");
    await p.waitForSelector("#voice-open");
    eq("إخفاء طلب التفعيل بعد ربط الجهاز", await p.locator("#voice-device-enable").count(), 0);
    hidden = true;
    await go("/student?hidden#feedback");
    await p.waitForFunction(
      () => !document.querySelector("#voice-open") && !!document.querySelector("link[href*=voice]"),
    );
    eq(
      "إخفاء صوت الطالب حتى مع الرابط المباشر",
      await p.locator("#voice-open,#student-voice").count(),
      0,
    );
    await p.evaluate(async () => {
      const mod = await import("/student-owner.js?v=2027-1");
      window.commands = [];
      window.editAccount = (id) =>
        mod.open(
          {
            rpc: async (name, params) => {
              window.commands.push({ name, params });
              return {
                data:
                  params.p_action === "get"
                    ? {
                        id,
                        reg: "I99211",
                        name: "Test Account",
                        spec: "BA",
                        level: "L3",
                        extra: [{ spec: "BA", level: "L2" }],
                      }
                    : { ok: true },
              };
            },
          },
          id,
          () => {},
          [
            ["BA", "BA"],
            ["MASTER_IG", "Master IG"],
          ],
        );
      return window.editAccount(null);
    });
    await p.fill("#st-owner input[name=studentName]", "Test Account");
    await p.fill("#st-owner input[name=registration]", "i99211");
    await p.check("#st-owner input[type=checkbox]");
    await p.click("#st-owner button[type=submit]");
    await p.waitForSelector("#st-owner", { state: "detached" });
    const created = await p.evaluate(() => window.commands[0]);
    check(
      "إضافة طالب بمستويين مختلفين",
      created.name === "student_owner" &&
        created.params.p_action === "create" &&
        created.params.p_args.reg === "I99211" &&
        created.params.p_args.secondary.level === "L2",
    );
    await p.evaluate(() => window.editAccount("sample"));
    eq(
      "تحميل المستوى الثاني عند فتح التعديل",
      await p.locator("#st-owner .st-pair:last-of-type select:last-of-type").last().inputValue(),
      "L2",
    );
    await p.uncheck("#st-owner input[type=checkbox]");
    await p.click("#st-owner button[type=submit]");
    await p.waitForSelector("#st-owner", { state: "detached" });
    check(
      "العودة إلى مستوى واحد",
      await p.evaluate(() => window.commands.at(-1).params.p_args.secondary === null),
    );
    await p.evaluate(() => window.editAccount("sample"));
    p.once("dialog", (d) => d.accept());
    await p.click("#st-owner .danger");
    await p.waitForSelector("#st-owner", { state: "detached" });
    eq(
      "الحظر من شاشة الحساب",
      await p.evaluate(() => window.commands.at(-1).params.p_action),
      "block",
    );
  } catch (error) {
    console.error(p.url(), p.errors, (await p.innerText("body")).slice(0, 280));
    throw error;
  } finally {
    await p.context().close();
  }
  return done();
}
