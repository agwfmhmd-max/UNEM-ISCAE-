import fs from "node:fs";
import path from "node:path";
import { suite, read, ROOT, newPage } from "./helpers.mjs";
import { SUPABASE_STUB } from "./load-app.mjs";
import { MOCK } from "./community.test.mjs";

export default async function run() {
  const s = suite("الدخول الموحّد وفضاء الطالب");
  const page = await newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const origin = "http://localhost";
  const account = {
    status: "approved",
    name: "Exemple Etudiant",
    reg: "I21567",
    level: "L3",
    spec: "BA",
  };
  const grade = {
    level: "L3",
    major: "BA",
    semester: "S5",
    academic_year: "2026-2027",
    moyenne: 14.25,
    decision: "Admis",
  };
  const base = { specialization: "BA", level: "L3", academic_year: "2026-2027", is_active: true };
  const rows = [
    {
      ...base,
      id: "a",
      title: "BA 1",
      group_name: "G1",
      rows: [{ day: "Lundi", time: "08h–10h", subject: "Assurances", room: "A" }],
    },
    {
      ...base,
      id: "b",
      title: "BA 2",
      group_name: "G2",
      rows: [{ day: "Mardi", time: "10h–12h", subject: "Finance", room: "B" }],
    },
    { ...base, id: "all", title: "Commun" },
    { ...base, id: "wrong", title: "Other", specialization: "FC" },
    { ...base, id: "old", title: "Old", academic_year: "2025-2026" },
    { ...base, id: "draft", title: "Draft", is_active: false },
  ];
  let policy = { visible:true, enabled:true }, enrollments = 0;
  let signedIn = false,
    token,
    summaryCalls = 0,
    offline = false,
    sessionActions = [];
  const capture = async (name) => {
    if (process.env.CAPTURE) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: path.join(process.env.CAPTURE, name + ".png"),
        fullPage: true,
      });
    }
  };
  await page.addInitScript("if(location.pathname==='/community'){" + MOCK + "}");
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    const json = (body) =>
      r.fulfill({ json: body, headers: { "access-control-allow-origin": "*" } });
    if (u.pathname.endsWith("/rpc/membership_visibility")) {
      if (policy === null) return r.abort();
      return json({ server_now: new Date().toISOString(), ...policy });
    }
    if (u.pathname.endsWith("/rpc/student_membership")) {
      enrollments++;
      return json({approved:true, full_name:account.name, reg_no:account.reg, spec:"BA", level:"L3", academic_year:2026, enrollment_status:"not_requested"});
    }
    if (u.pathname.endsWith("/rpc/student_gate")) {
      const b = r.request().postDataJSON();
      sessionActions.push(b.p_action);
      if (b.p_action === "lookup") return json({ found: true });
      if (b.p_action === "login") {
        signedIn = true;
        token = b.p_token;
      }
      if (b.p_action === "logout") signedIn = false;
      return json(signedIn && token === b.p_token ? account : { status: "none" });
    }
    if (u.pathname.endsWith("/rpc/community_visibility")) return json({ visible: true });
    if (u.href.includes("supabase-js"))
      return r.fulfill({
        contentType: "application/javascript",
        body: new URL(r.request().frame().url()).pathname === "/community" ? "" : SUPABASE_STUB,
      });
    if (u.pathname.startsWith("/rest/")) return json([]);
    if (u.origin !== origin) return r.abort();
    if (u.pathname === "/api/student") {
      summaryCalls++;
      const b = r.request().postDataJSON();
      if (offline) return r.fulfill({ status: 503, body: "" });
      return json(
        signedIn && b.token === token ? { ...account, grades: [grade] } : { status: "none" },
      );
    }
    if (u.pathname === "/api/public/schedules") return json(rows);
    if (u.pathname.startsWith("/api/")) return json([]);
    if (
      ["/", "/login", "/student", "/community", "/membership", "/emplois", "/resultats"].includes(
        u.pathname,
      )
    )
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: read("src/legacy/" + (u.pathname.slice(1) || "app") + ".html"),
      });
    const f = path.join(ROOT, "public", u.pathname);
    return fs.existsSync(f) ? r.fulfill({ path: f }) : r.abort();
  });
  page.setDefaultTimeout(6500);
  const go = async (url) => {
    await page.goto(origin + url, { waitUntil: "commit" });
  };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  try {
    await go("/");
    await page.waitForSelector("#ug-guest");
    s.check(
      "الصفحة الأولى تعرض الدخول دون طلب حساب افتراضي",
      page.url() === origin + "/login" && !sessionActions.length,
    );
    s.eq("لا زر إداري في البوابة", await page.locator("#ug-staff").count(), 0);
    await capture("gate");
    await page.click("#ug-lang");
    s.check(
      "الفرنسية على الهاتف",
      (await fits()) &&
        (await page.locator("#ug-guest").innerText()) === "Continuer en tant qu’invité",
    );
    await page.click("#ug-lang");
    await page.click("#ug-guest");
    await page.waitForSelector("#student-link");
    s.check(
      "الضيف لا يُنشئ جلسة طالب",
      !sessionActions.length && !(await page.evaluate(() => localStorage.getItem("unem_student"))),
    );
    s.check("لا يكفي الإعداد الافتراضي القديم لعرض الانتساب", !(await page.isVisible("#membership-top-cta")));
    await go("/community");
    await page.waitForSelector("#nlB");
    s.check(
      "المجتمع يوجّه الضيف للدخول العام دون نموذج آخر",
      !(await page.locator("#ug-form").count()),
    );
    await page.click("#nlB");
    await page.fill("#ug-name", account.name);
    await page.fill("#ug-reg", account.reg);
    await page.click("#ug-go");
    await page.waitForSelector(".card");
    s.check(
      "العودة للمجتمع بالجلسة نفسها",
      new URL(page.url()).pathname === "/community" &&
        sessionActions.filter((a) => a === "login").length === 1 &&
        !(await page.locator("#ug-form").count()),
    );
    await page.click("#meBtn");
    await page.click('a[href="/student#schedule"]');
    await page.waitForSelector("#group");
    s.check(
      "رقم الطالب والنتيجة من جلسة مؤكدة",
      (await page.innerText("#scope")).includes(account.reg) &&
        (await page.innerText("#grades")).includes("14.25") &&
        !page.url().includes(account.reg),
    );
    s.check(
      "المشترك متاح قبل تحديد المجموعة",
      (await page.innerText("#timetables")).includes("Commun") &&
        !/Other|Old|Draft|BA [12]/.test(await page.innerText("#timetables")),
    );
    await page.selectOption("#group", "G2");
    s.check(
      "اختيار المجموعة يعرض حصصها فقط",
      (await page.innerText("#timetables")).includes("Finance") &&
        !/Assurances|Other/.test(await page.innerText("#timetables")),
    );
    await capture("student-mobile");
    await page.reload();
    await page.waitForSelector("#group");
    s.eq("تذكّر المجموعة لنفس الطالب والسنة", await page.inputValue("#group"), "G2");
    await page.selectOption("#year", "2025-2026");
    s.check(
      "تبديل السنة يغيّر الجدول",
      (await page.innerText("#timetables")).includes("Old") &&
        !(await page.innerText("#timetables")).includes("Finance"),
    );
    await page.selectOption("#year", "2026-2027");
    await page.click("#language");
    for (const width of [320, 390, 768, 1366]) {
      await page.setViewportSize({ width, height: 844 });
      s.check(
        "تخطيط فرنسي بعرض " + width,
        (await fits()) && (await page.innerText("#grades")).includes("14,25"),
      );
    }
    await capture("student-desktop");
    await page.click('#timetables a[href="/emplois?open=b"]');
    await page.waitForSelector("#viewer", { state: "visible" });
    s.check("العارض يفتح الجدول المختار", (await page.innerText("#viewer")).includes("Finance"));
    await go("/");
    await page.waitForSelector('#student-link[href="/student"]');
    await page.click("#student-link");
    await page.waitForSelector(".grade");
    s.check(
      "من الرئيسية إلى فضائي بلا تسجيل ثان",
      sessionActions.filter((a) => a === "login").length === 1,
    );
    await page.click("#details");
    await page.waitForSelector("#unem-auto-note");
    s.eq(
      "تنتقل صفحة التفاصيل إلى رقم صاحب الجلسة",
      await page.inputValue("#matricule"),
      account.reg,
    );
    s.check(
      "الاحتفاظ بأدوات رفع النتائج القديمة والجديدة",
      await page.evaluate(
        () =>
          !!window.UnemAutoSync?.runNow &&
          !!document.getElementById("as-enabled") &&
          !!document.querySelector('#sheet-auto-sync a[href="/#official-review"]'),
      ),
    );
    s.check(
      "ينسخ المشرف تقرير الفحص محليًا",
      await page.evaluate(async () => {
        let copied = "";
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: (text) => { copied = text; } },
        });
        document.getElementById("as-status").textContent = "Test local";
        await window.UnemAutoSync.copyReport();
        return copied === "Test local" && !window.UnemAutoSync.testMail;
      }),
    );
    await go("/student");
    await page.waitForSelector(".grade");
    offline = true;
    await page.reload();
    await page.waitForSelector("#retry");
    s.check(
      "عند انقطاع الاتصال لا تُعرض نتائج من الذاكرة",
      !(await page.locator(".grade").count()),
    );
    offline = false;
    await page.click("#retry");
    await page.waitForSelector(".grade");
    policy = null;
    await go("/membership");
    await page.waitForSelector("#student-link");
    s.check("الرابط المباشر مغلق عند انقطاع خدمة الظهور", enrollments === 0 && !(await page.isVisible("#membership-top-cta")));
    policy = { admin_controlled:true, enabled:true, visible:true };
    await page.reload();
    await page.waitForSelector("#membership-top-cta", {state:"visible"});
    await page.click("#membership-top-cta");
    await page.waitForSelector("#requestMembership", {state:"visible"});
    s.eq("فُتح الانتساب بعد التفعيل", enrollments, 1);
    policy = { admin_controlled:true, enabled:false, visible:false };
    await page.evaluate(()=>window.dispatchEvent(new StorageEvent("storage",{key:"unem_membership_change"})));
    await page.waitForSelector("#student-link");
    s.check("إخفاء الانتساب يسحب الصفحة المفتوحة", !(await page.isVisible("#membership-top-cta")));
    await go("/student");
    await page.waitForSelector(".grade");
    await page.click("#logout");
    await page.waitForSelector("#ug-form");
    const before = summaryCalls;
    await go("/student");
    await page.waitForSelector("#ug-form");
    s.check(
      "تسجيل الخروج يمنع إعادة جلب الملف",
      !signedIn &&
        before === summaryCalls &&
        !(await page.evaluate(() => localStorage.getItem("unem_student"))),
    );
    await page.click("#ug-guest");
    await page.waitForSelector("#copyright-year");
    await page.click("#lang-toggle");
    await page.locator("#copyright-year").scrollIntoViewIfNeeded();
    await page.locator("#copyright-year").click({clickCount:4});
    s.check("يبقى الدخول الإداري مخفيًا بعد أربع نقرات", !(await page.isVisible("#admin-login-overlay")) && !(await page.isVisible("#admin-quick-access")));
    await page.locator("#copyright-year").click();
    await page.waitForSelector("#admin-login-overlay", { state: "visible" });
    s.check("النقرة الخامسة تفتح الإدارة بعد تغيير اللغة", true);
    s.eq("لا أخطاء JavaScript", page.errors, []);
  } finally {
    await page.context().close();
  }
  return s.done();
}
