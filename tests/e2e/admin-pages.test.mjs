import { read, suite } from "./helpers.mjs";
import { loadApp } from "./load-app.mjs";

function setup() {
  window.requests = [];
  const rooms = [
    "general",
    "class:BA:L2",
    "class:BA:L3",
    "class:IG:L1",
    "class:MASTER_IG:M1",
    "level:L2",
    "spec:BA",
    "spec:IG",
    "spec:MASTER_IG",
  ];
  let assignments = [];
  window.testAdmin = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "staff" } } } }),
      onAuthStateChange: (fn) => {
        window.authListener = fn;
      },
    },
    async rpc(name, params) {
      window.requests.push({ name, params });
      if (name === "portal_allowed") return { data: params.p_right === sessionStorage.right };
      if (name === "mda_footer") return { data: { mode: "name", value: "" } };
      if (name === "save_mda_footer") return { data: params };
      if (name === "get_my_role") return { data: sessionStorage.role || "admin" };
      if (name === "admin_student_logins")
        return {
          data: {
            summary: {
              students: 12,
              visits: 27,
              days: [{ day: params.p_start, visits: 27, students: 12 }],
              hours: [
                { hour: 8, visits: 10, students: 7 },
                { hour: 16, visits: 17, students: 8 },
              ],
              groups: [
                {
                  spec: params.p_spec || "BA",
                  level: params.p_level || "L2",
                  visits: 21,
                  students: 9,
                },
                { spec: "IG", level: "L1", visits: 6, students: 4 },
              ],
            },
            rows: [
              {
                name: "Étudiant Exemple",
                reg: "I21111",
                at: "2026-12-31T08:15:00Z",
                scopes: [{ spec: "BA", level: "L2" }],
              },
            ],
          },
        };
      if (name !== "admin_room_scopes") return { data: [] };
      const { p_action, p_key, p_reg, p_confirm } = params;
      if (p_action === "list") return { data: { rooms, assignments } };
      const record = {
        name: "Étudiant Exemple",
        account: "account-1",
        reg: p_reg,
        key: p_key,
        total: 1,
      };
      if (p_action === "preview")
        return { data: { ...record, rooms: p_key === "all" ? rooms : [p_key] } };
      if (p_confirm !== "account-1") return { error: { code: "42501" } };
      assignments = p_action === "grant" ? [record] : [];
      return { data: { ok: true } };
    },
  };
}
export default async function run() {
  const s = suite("صفحتا المشرف الرئيسي");
  const template = read("src/lib/admin-page.server.ts").match(/<!doctype html>[\s\S]*?<\/html>/)[0];
  const pg = await loadApp(read("src/legacy/app.html"), {
    initScript: setup,
    extraRoutes: async (r, u) => {
      if (
        u.pathname === "/admin-logins" ||
        u.pathname === "/admin-rooms" ||
        u.pathname === "/admin-footer"
      ) {
        await r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: template.replace(/data-page="[^"]+"/, 'data-page="' + u.pathname.slice(7) + '"'),
        });
        return true;
      }
      if (
        u.href.includes("@supabase/supabase-js") &&
        r.request().frame().url().includes("/admin-")
      ) {
        await r.fulfill({
          contentType: "application/javascript",
          body: "window.supabase={createClient:()=>window.testAdmin}",
        });
        return true;
      }
      return false;
    },
  });
  pg.setDefaultTimeout(6000);
  const capture = async (name) => {
    if (process.env.ADMIN_PREVIEW)
      await pg.screenshot({
        path: process.env.ADMIN_PREVIEW + "/" + name + ".png",
        fullPage: true,
      });
  };
  const last = () => pg.evaluate(() => window.requests.at(-1).params);
  try {
    await pg.evaluate(() => {
      document.getElementById("welcome-splash")?.remove();
      document.getElementById("admin-dashboard-overlay").classList.remove("hidden");
      currentUserRole = "admin";
      currentUserId = "fixture";
      adminDashHome();
      updateAdminDashboardCards();
    });
    s.eq(
      "صلاحيات دقيقة متاحة في لوحة الإدارة",
      await pg.evaluate(
        () =>
          ADMIN_PERMISSIONS.map(([k]) => k).filter((k) =>
            ["manage_footer", "manage_room_scopes", "view_student_logins"].includes(k),
          ).length,
      ),
      3,
    );
    s.eq("بطاقة تذييل المنصة", await pg.locator('[data-dash-key="footer"]').count(), 1);
    const allowedSchedule = await pg.evaluate(async () => {
      let mounted = 0;
      const alert = window.alert;
      window.alert = () => {};
      window.UNEMSchedAdmin = {
        mount() {
          mounted++;
        },
      };
      currentUserRole = "user";
      myPermissions = { manage_schedules: true };
      updateAdminDashboardCards();
      openSchedulesAdmin();
      await Promise.resolve();
      myPermissions = {};
      openSchedulesAdmin();
      await Promise.resolve();
      window.alert = alert;
      currentUserRole = "admin";
      adminDashHome();
      updateAdminDashboardCards();
      return mounted;
    });
    s.eq("إدارة الجداول متاحة فقط لمن لديه الصلاحية", allowedSchedule, 1);
    const sent = await pg.evaluate(async () => {
      const calls = [];
      const f = window.fetch;
      window.fetch = async (u, opts) => {
        if (String(u).includes("/push/")) {
          calls.push([String(u).split("/").pop(), JSON.parse(opts.body).audience]);
          return Response.json({ total: 1 });
        }
        return f(u, opts);
      };
      getAccessToken = async () => "test";
      window.confirm = () => true;
      for (const [spec, level] of [
        ["BA", "L1"],
        ["", "L2"],
        ["FC", ""],
        ["", ""],
        ["BA", "M2"],
      ]) {
        for (const [k, v] of Object.entries({
          "push-input-title": "Test",
          "push-input-body": "Message",
          "push-spec": spec,
          "push-level": level,
        }))
          document.getElementById(k).value = v;
        await sendPushNotificationAdmin();
      }
      window.fetch = f;
      return calls;
    });
    s.eq("عام أو تخصص أو مستوى أو كلاهما، ومنع التوليفة المتعارضة", sent, [
      ["target", { spec: "BA", level: "L1" }],
      ["target", { spec: null, level: "L2" }],
      ["target", { spec: "FC", level: null }],
      ["send", { spec: null, level: null }],
    ]);
    s.eq("بطاقة المشرفين", await pg.locator('[data-dash-key="room-scopes"]').count(), 1);
    await pg.click('[data-dash-key="login-stats"]');
    await pg.waitForSelector("#login-report svg");
    s.check("بطاقة الدخول تفتح صفحة مستقلة", pg.url().endsWith("/admin-logins"));
    s.eq(
      "رسم بياني زمني وتوزيع حسب المسار",
      await pg.locator(".lr-plot svg polyline,.lr-distribution li").count(),
      3,
    );
    await pg.click(".lr-switch button:last-child");
    await pg.locator(".lr-slider").focus();
    await pg.keyboard.press("Home");
    s.check(
      "استعراض الساعات الصفرية دون اتصال جديد",
      (await pg.innerText(".lr-plot output")).includes("00:00"),
    );
    s.eq("تغيير الرسم محلي", await pg.evaluate(() => window.requests.length), 2);
    for (const [spec, level] of [
      ["BA", ""],
      ["", "L2"],
      ["BA", "L2"],
      ["MASTER_IG", "M1"],
    ]) {
      await pg.selectOption("[name=spec]", spec);
      await pg.selectOption("[name=level]", level);
      await pg.click("[type=submit]");
      await pg.waitForSelector(".lr-plot svg");
      const p = await last();
      s.eq("فلترة " + spec + " " + level, [p.p_spec, p.p_level], [spec || null, level || null]);
    }
    for (const width of [320, 390, 1280]) {
      await pg.setViewportSize({ width, height: 870 });
      s.check(
        "الرسم داخل شاشة " + width,
        await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
      if (width !== 320) await capture("report-v27-" + width);
    }
    await pg.click('a[href="/admin-rooms"]');
    await pg.waitForSelector("fieldset:enabled");
    await pg.fill("[name=reg]", "I21111");
    await pg.selectOption("[name=spec]", "BA");
    await pg.selectOption("[name=level]", "L2");
    await pg.click("[type=submit]");
    await pg.waitForSelector(".review button");
    s.eq(
      "التحقق لا يعيّن الطالب",
      [(await last()).p_action, (await last()).p_key],
      ["preview", "class:BA:L2"],
    );
    await pg.selectOption("[name=kind]", "level");
    s.eq("تغيير التفويض يلغي التأكيد السابق", await pg.locator(".review button").count(), 0);
    await pg.selectOption("[name=level]", "L2");
    await pg.click("[type=submit]");
    s.eq("كل غرف المستوى", (await last()).p_key, "level:L2");
    await pg.selectOption("[name=kind]", "spec");
    await pg.click("[type=submit]");
    s.eq("كل غرف التخصص", (await last()).p_key, "spec:BA");
    await pg.selectOption("[name=kind]", "all");
    await pg.click("[type=submit]");
    await pg.waitForSelector(".review button");
    s.eq("جميع الغرف", (await last()).p_key, "all");
    await capture("room-admin-v27");
    await pg.click(".review button");
    await pg.waitForSelector(".grant");
    s.check("تفويض واحد باسم الطالب ورقمه", (await pg.innerText(".grant")).includes("I21111"));
    await pg.setViewportSize({ width: 320, height: 820 });
    s.check(
      "التفويض داخل شاشة الهاتف",
      await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    pg.once("dialog", (d) => d.accept());
    await pg.click(".grant button");
    await pg.waitForSelector(".grant", { state: "detached" });
    s.eq(
      "السحب والتعيين لنفس الحساب المُتحقق منه",
      await pg.evaluate(() =>
        window.requests
          .filter((r) => r.params?.p_confirm)
          .map((r) => [r.params.p_action, r.params.p_confirm]),
      ),
      [
        ["grant", "account-1"],
        ["revoke", "account-1"],
      ],
    );
    await pg.click("#language");
    await pg.waitForSelector("fieldset:enabled");
    s.eq("الإدارة بالفرنسية", await pg.getAttribute("html", "lang"), "fr");
    await pg.evaluate(() => window.authListener("SIGNED_OUT", null));
    s.eq("تسجيل الخروج يمسح بيانات التفويض", await pg.locator("#room-admin").count(), 0);
    await pg.evaluate(() => (sessionStorage.role = "uploader"));
    for (const route of ["admin-logins", "admin-rooms", "admin-footer"]) {
      await pg.goto("http://localhost/" + route);
      await pg.waitForFunction(() =>
        document.getElementById("state")?.textContent.includes("réservée"),
      );
      s.eq("منع المفوّض من " + route, await pg.evaluate(() => window.requests.map((x) => x.name)), [
        "get_my_role",
        "portal_allowed",
      ]);
    }
    await pg.evaluate(() => (sessionStorage.right = "manage_footer"));
    await pg.goto("http://localhost/admin-footer");
    await pg.waitForSelector("fieldset:enabled");
    await pg.selectOption("#footer-mode", "whatsapp");
    await pg.fill("#footer-value", "+222 20479962");
    await pg.click("form button");
    s.eq("حفظ الوجهة لمشرف مفوض حصرا", await last(), {
      p_mode: "whatsapp",
      p_value: "22220479962",
    });
    await pg.selectOption("#footer-mode", "link");
    await pg.fill("#footer-value", "https://example.org/test");
    await pg.click("form button");
    s.eq("رابط آمن", await last(), { p_mode: "link", p_value: "https://example.org/test" });
    await pg.selectOption("#footer-mode", "name");
    await pg.click("form button");
    s.eq("العودة إلى عرض الاسم فقط", await last(), { p_mode: "name", p_value: "" });
    await pg.evaluate(() => (sessionStorage.right = "view_student_logins"));
    await pg.goto("http://localhost/admin-logins");
    await pg.waitForSelector("#login-report svg");
    s.eq("عرض السجل دون صلاحية إدارة الغرف", await pg.locator('a[href="/admin-rooms"]').count(), 0);
    await pg.route("**/api/public/footer", (r) => r.fulfill({ json: { mode: "name", value: "" } }));
    await pg.evaluate(() => {
      const sign = document.createElement("button");
      sign.className = "mda-sign";
      sign.textContent = "MDA";
      document.body.append(sign);
    });
    await pg.addScriptTag({ url: "/mda-action.js" });
    await pg.click(".mda-sign");
    s.check(
      "عرض الاسم بنقرة واحدة",
      (await pg.innerText("#mda-name")).includes("Mohamed Dah Agove"),
    );
    s.eq("لا أخطاء متصفح", pg.errors, []);
    return s.done();
  } finally {
    await pg.context().close();
  }
}
