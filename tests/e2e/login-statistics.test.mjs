// Browser-only fixtures. No students, credentials or remote RPCs are used.
import { suite, read } from "./helpers.mjs";
import { loadApp } from "./load-app.mjs";

export default async function run() {
  const s = suite("سجل دخول الطلاب للمشرف الرئيسي");
  const pg = await loadApp(read("src/legacy/app.html"));
  const report = "#login-report",
    card = '[data-dash-key="login-stats"]';
  pg.setDefaultTimeout(5000);
  try {
    s.check(
      "لا تحميل للإحصائيات في الواجهة العامة",
      !pg.loaded.some((p) => p.includes("admin-login-statistics")),
    );
    await pg.evaluate(async () => {
      document.getElementById("welcome-splash")?.remove();
      document.getElementById("admin-dashboard-overlay").classList.remove("hidden");
      window.reportCalls = [];
      window.reportMode = "ok";
      const original = supabaseClient;
      supabaseClient = new Proxy(original, {
        get(target, key) {
          if (key !== "rpc") return target[key];
          return async (name, args) => {
            if (name !== "admin_student_logins") return target.rpc(name, args);
            window.reportCalls.push(args);
            if (window.reportMode === "delay")
              await new Promise((resolve) => (window.releaseReport = resolve));
            if (window.reportMode === "missing") return { error: { code: "PGRST202" } };
            if (window.reportMode === "denied") return { error: { code: "42501" } };
            if (window.reportMode === "empty")
              return {
                data: {
                  rows: [],
                  summary: { visits: 0, students: 0, groups: [], days: [], hours: [] },
                },
              };
            const more = !!args.p_before_id;
            const at = "2031-01-31T12:05:59.912357+00:00";
            const data = {
              rows: [
                {
                  name: more ? "Second Student" : "Etudiant Exemple",
                  at,
                  reg: more ? "I22222" : "I21001",
                  scopes: [{ spec: "BA", level: "L2" }],
                },
                {
                  name: "<img src=x onerror=alert(1)>",
                  at,
                  reg: "I22002",
                  scopes: [{ spec: "MASTER_IG", level: "M1" }],
                },
              ],
              next: more ? null : { at, id: "78" },
              summary: more
                ? null
                : {
                    visits: 27,
                    students: 18,
                    days: [
                      { day: "2031-01-30", visits: 12, students: 8 },
                      { day: "2031-01-31", visits: 15, students: 14 },
                    ],
                    hours: [
                      { hour: 9, visits: 21, students: 16 },
                      { hour: 12, visits: 6, students: 5 },
                    ],
                    groups: [
                      { spec: "BA", level: "L2", visits: 22, students: 15 },
                      { spec: "MASTER_IG", level: "M1", visits: 5, students: 3 },
                    ],
                  },
            };
            return { data };
          };
        },
      });
      currentUserRole = "uploader";
      currentUserId = "delegate";
      myPermissions = {
        view_analytics: true,
        view_student_registrations: true,
        manage_supervisors: true,
      };
      adminDashHome();
      updateAdminDashboardCards();
      await adminDashOpen("login-stats");
    });
    s.eq(
      "المشرف المفوّض لا يرى البطاقة ولا يستطيع فتحها",
      await pg.locator(card + "," + report).count(),
      0,
    );
    s.check(
      "إحصائيات الزيارات تبقى متاحة بصلاحيتها الأصلية",
      await pg.isVisible('button[onclick*="analytics"]'),
    );
    await pg.evaluate(() => {
      currentUserRole = "admin";
      currentUserId = "fixture";
      updateAdminDashboardCards();
      updateAdminDashboardCards();
      window.unemAdminCaptions();
    });
    s.eq("بطاقة واحدة للمشرف الرئيسي", await pg.locator(card).count(), 1);
    // Retain coverage for the legacy in-dashboard renderer. The cards themselves
    // navigate to the dedicated pages tested in admin-pages.test.mjs.
    await pg.evaluate(() => adminDashOpen("login-stats"));
    await pg.waitForSelector("#login-report tbody");
    s.eq("لا تكرار للطلب", await pg.evaluate(() => window.reportCalls.length), 1);
    s.eq(
      "عدد الطلاب منفصل عن عدد مرات الدخول",
      await pg.locator(report + " strong").allTextContents(),
      ["18", "27"],
    );
    s.eq(
      "بيانات الطالب وتاريخ الدخول بتوقيت نواكشوط",
      await pg.locator(report + " tbody tr:first-child bdi").allTextContents(),
      ["Etudiant Exemple", "I21001", "BA · L2", "31/01/2031", "12:05:59"],
    );
    s.eq("أسماء الطلاب تُدرج كنص فقط", await pg.locator(report + " tbody img").count(), 0);
    s.check(
      "تجميع حسب اليوم والتخصص والمستوى",
      (await pg.innerText(report)).includes("Master IG") &&
        (await pg.innerText(report)).includes("30/01/2031"),
    );
    await pg.click(".lr-switch button:last-child");
    s.check("تجميع حسب الساعة", (await pg.innerText(".lr-bars")).includes("09:00"));
    for (const [width, lang] of [
      [320, "ar"],
      [390, "ar"],
      [1280, "ar"],
      [390, "fr"],
      [1280, "fr"],
    ]) {
      if (width === 390 && lang === "fr") {
        await pg.evaluate(async () => {
          adminDashHome();
          document.documentElement.lang = "fr";
          window.unemAdminCaptions();
          await adminDashOpen("login-stats");
        });
        await pg.waitForSelector("#login-report tbody");
        s.check(
          "التقرير بالفرنسية",
          (await pg.innerText(report)).includes("Connexions étudiantes"),
        );
      }
      await pg.setViewportSize({ width, height: 910 });
      const over = await pg.evaluate(() => {
        const root = document.querySelector("#login-report");
        return [
          root,
          root.closest(".modal-content"),
          ...root.querySelectorAll("fieldset,table,article"),
        ].some((n) => n.scrollWidth > n.clientWidth + 2);
      });
      s.check("عرض " + width + " " + lang + " دون تمرير أفقي", !over);
      if (process.env.LOGIN_CAPTURE) {
        await pg.evaluate(
          () => (document.querySelector("#login-report").closest(".modal-content").scrollTop = 200),
        );
        await pg.screenshot({
          path: process.env.LOGIN_CAPTURE + "/report-" + width + "-" + lang + ".png",
        });
      }
    }
    await pg.fill("[name=start]", "2031-01-30");
    await pg.fill("[name=end]", "2031-01-31");
    await pg.fill("[name=from]", "08:00");
    await pg.fill("[name=to]", "12:05");
    await pg.selectOption("[name=spec]", "BA");
    await pg.selectOption("[name=level]", "L2");
    await pg.fill("#login-report [name=query]", "  I21001 ");
    await pg.click("#login-report [type=submit]");
    s.eq("الفلاتر في استعلام واحد", await pg.evaluate(() => window.reportCalls.at(-1)), {
      p_start: "2031-01-30",
      p_end: "2031-01-31",
      p_from: "08:00",
      p_to: "12:05",
      p_spec: "BA",
      p_level: "L2",
      p_search: "I21001",
      p_before_at: null,
      p_before_id: null,
    });
    await pg.click(".lr-log nav button:last-child");
    s.check(
      "الصفحة التالية تحتفظ بالفلاتر والدقة الزمنية",
      await pg.evaluate(() => {
        const p = window.reportCalls.at(-1);
        return (
          p.p_before_id === "78" &&
          p.p_before_at.includes(".912357") &&
          p.p_spec === "BA" &&
          document.querySelector(".lr-log").innerText.includes("Second Student")
        );
      }),
    );
    await pg.click(".lr-log nav button:first-child");
    s.check("الرجوع للسجل الأول", await pg.isDisabled(".lr-log nav button:first-child"));
    const calls = await pg.evaluate(() => window.reportCalls.length);
    await pg.fill("[name=to]", "07:59");
    await pg.click("#login-report [type=submit]");
    s.eq(
      "منع الفترة المعكوسة قبل الاتصال",
      await pg.evaluate(() => window.reportCalls.length),
      calls,
    );
    await pg.fill("[name=to]", "18:00");
    for (const [mode, message] of [
      ["missing", "mise à jour"],
      ["denied", "réservé"],
      ["empty", "Aucune connexion"],
    ]) {
      await pg.evaluate((value) => (window.reportMode = value), mode);
      await pg.click("#login-report [type=submit]");
      s.check(
        "بدون بيانات سابقة عند " + mode,
        (await pg.innerText(report)).includes(message) &&
          !(await pg.locator(report + " tbody").count()),
      );
    }
    await pg.evaluate(() => (window.reportMode = "delay"));
    await pg.click("#login-report [type=submit]");
    await pg.evaluate(() => {
      adminDashHome();
      window.releaseReport();
    });
    s.eq("الرد المتأخر لا يعيد السجل المغلق", await pg.locator(report).count(), 0);
    await pg.evaluate(async () => {
      window.reportMode = "ok";
      await adminDashOpen("login-stats");
    });
    await pg.waitForSelector("#login-report tbody");
    await pg.evaluate(() => {
      currentUserRole = "user";
      currentUserId = null;
      syncAdminQuickAccess();
    });
    s.eq("سحب الصلاحية يمسح البطاقة والسجل", await pg.locator(card + "," + report).count(), 0);
    s.eq("لا أخطاء متصفح", pg.errors, []);
    return s.done();
  } finally {
    await pg.context().close();
  }
}
