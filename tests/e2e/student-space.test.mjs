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
  const dual=[{spec:"BA",level:"L3"},{spec:"BA",level:"L2"},{spec:"BA",level:"L2"}];
  const extras=[
    {...base,id:"c",level:"L2",group_name:"G1",title:"Comptabilité L2"},
    {...base,id:"d",level:"L2",group_name:"G2",title:"Marketing L2"},
    {...base,id:"e",level:"L1",title:"Unrelated L1"},
    {...base,id:"f",level:"L2",specialization:"FC",title:"Unrelated FC"},
  ];
  let officialOnly=false;
  let policy = { visible:true, enabled:true }, enrollments = 0;
  let conflict=false, photo=null, communityVisible=true;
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
      if (r.request().postDataJSON().p_token) return json({visible:false});
      return json({ server_now: new Date().toISOString(), ...policy });
    }
    if (u.pathname.endsWith("/rpc/student_membership")) {
      enrollments++;
      if(policy?.newStudent)return json({approved:true,card_enabled:false,full_name:account.name,reg_no:account.reg,spec:"BA",level:"L3",academic_year:2026,enrollment_status:"approved"});
      if(policy?.card_access)return json({approved:true,card_enabled:true,card_code:"UNEM-ISCAE-2026-0050",token:"TESTMEMBER123456",full_name:account.name,reg_no:account.reg,spec:"BA",level:"L3",academic_year:2026,phone:null,enrollment_status:"approved"});
      return json({approved:true, full_name:account.name, reg_no:account.reg, spec:"BA", level:"L3", academic_year:2026, enrollment_status:"not_requested"});
    }
    if(u.pathname.endsWith("/rpc/student_study_status")){
      const b=r.request().postDataJSON();
      return json(signedIn && token===b.p_token?account:{status:"none"});
    }
    if (u.pathname.endsWith("/rpc/student_gate")) {
      const b = r.request().postDataJSON();
      sessionActions.push(b.p_action);
      if (b.p_action === "lookup") return json({ found: true });
      if (b.p_action === "login" && conflict) return json({error:"device_in_use",device_type:"phone"});
      if (b.p_action === "login") {
        signedIn = true;
        token = b.p_token;
      }
      if (b.p_action === "logout") signedIn = false;
      return json(signedIn && token === b.p_token ? account : { status: "none" });
    }
    if (u.pathname.endsWith("/rpc/community_visibility")) return json({ visible: communityVisible });
    if (u.href.includes("supabase-js"))
      return r.fulfill({
        contentType: "application/javascript",
        body: new URL(r.request().frame().url()).pathname === "/community" ? "" : SUPABASE_STUB,
      });
    if (u.pathname.startsWith("/rest/")) return json([]);
    if (u.origin !== origin) return r.abort();
    if (u.pathname === "/api/student-photo") {
      const b=r.request().postDataJSON();
      if(!signedIn || b.token!==token || !b.session)return r.fulfill({status:403,body:""});
      if(b.image!==undefined)photo=b.image||null;
      return json({reg:account.reg,avatar_data:photo});
    }
    if (u.pathname === "/api/student") {
      summaryCalls++;
      const b = r.request().postDataJSON();
      if (offline) return r.fulfill({ status: 503, body: "" });
      return json(
        signedIn && b.token === token ? { ...account, grades: [grade] } : { status: "none" },
      );
    }
    if (u.pathname === "/api/public/schedules") return json(account.enrollments&&!officialOnly?[...rows,...extras]:rows);
    if (u.pathname === "/api/public/official") return json([{
      kind:"schedules",academic_year:"2026-2027",source_url:"https://www.iscae.mr/storage/avis/fixture.pdf",
      page_index:[{track:"BA",level:"L2",page:7},{track:"BA",level:"L1",page:2}]
    }]);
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
    policy={admin_controlled:true,enabled:true,visible:true};
    await page.reload();
    await page.waitForSelector("#student-link");
    s.check("لا يظهر الانتساب للضيف حتى عند فتحه", !(await page.evaluate(()=>window.UNEM_GATE.membershipReady)) && !(await page.isVisible("#membership-top-cta")));
    await go("/membership");
    await page.waitForSelector("#student-link");
    s.check("لا يستدعي الرابط المباشر بيانات طالب للضيف", enrollments===0 && new URL(page.url()).pathname==="/");
    policy={visible:true,enabled:true};
    await go("/community");
    await page.waitForSelector("#nlB");
    s.check(
      "المجتمع يوجّه الضيف للدخول العام دون نموذج آخر",
      !(await page.locator("#ug-form").count()),
    );
    await page.click("#nlB");
    await page.fill("#ug-name", account.name);
    await page.fill("#ug-reg", account.reg);
    conflict=true;
    await page.click("#ug-go");
    await page.waitForSelector("#ug-help");
    const wa=new URL(await page.getAttribute("#ug-help","href"));
    s.check("تعارض الجلسة يعرض رقم المشرف ورسالة واتساب دون بلاغ تلقائي",
      wa.origin==="https://wa.me" && wa.pathname==="/22220479962" &&
      wa.searchParams.get("text").includes(account.reg) && wa.searchParams.get("text").includes(account.name) &&
      !sessionActions.includes("report_device_in_use") && !(await page.locator("#ug-report").count()));
    conflict=false;sessionActions=[];
    await page.click("#ug-go");
    await page.waitForSelector(".card");
    s.check(
      "العودة للمجتمع بالجلسة نفسها",
      new URL(page.url()).pathname === "/community" &&
        sessionActions.filter((a) => a === "login").length === 1 &&
        !(await page.locator("#ug-form").count()),
    );
    await page.click("#meBtn");
    communityVisible=false;
    await page.click('a[href="/student#schedule"]');
    await page.waitForSelector("#photo-pick");
    const picture=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=50;const g=c.getContext("2d");g.fillStyle="green";g.fillRect(0,0,50,50);return c.toDataURL().split(",")[1]});
    await page.setInputFiles("#photo-file",{name:"student.png",mimeType:"image/png",buffer:Buffer.from(picture,"base64")});
    await page.waitForSelector("#photo:visible");
    s.check("صورة مضغوطة في فضاء الطالب عند إخفاء المجتمع",photo?.startsWith("data:image/jpeg;base64,") && photo.length<120000 && await page.evaluate(()=>JSON.parse(localStorage.unem_student_avatar).reg==="I21567"));
    communityVisible=true;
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
    account.enrollments=dual;
    await go("/community");
    await page.waitForSelector(".card");
    await page.evaluate(pair=>{me.enrollments=pair;tab="rooms";render()},dual);
    const roomIds=await page.locator("#main [data-room]").evaluateAll(items=>items.map(el=>el.dataset.room));
    s.check("غرف المستويين والتخصص بلا تكرار أو وصول لمستوى ثالث",
      ["class:BA:L2","class:BA:L3","level:L2","level:L3","spec:BA"].every(x=>roomIds.includes(x))
      && !roomIds.includes("level:L1")&&new Set(roomIds).size===roomIds.length,roomIds);
    await page.click('#main a[href="/student#schedule"]');
    await page.waitForSelector("#group-1");
    s.eq("قسم مستقل لكل جدول",await page.locator(".study-level h3").allTextContents(),["BA · L3","BA · L2"]);
    s.eq("المجموعة مستقلة لكل مستوى",await page.inputValue("#group-0"),"G2");
    s.eq("لا يُنقل اختيار المجموعة للمستوى الثاني",await page.inputValue("#group-1"),"");
    await page.selectOption("#group-1","G1");
    const text=await page.innerText("#timetables");
    s.check("الجدولان معًا دون تسريب مجموعة أو تخصص آخر",text.includes("Comptabilité L2")&&text.includes("Finance")&&!/Unrelated|Marketing|Assurances|Other/.test(text));
    await page.selectOption("#year-0","2025-2026");
    s.check("تبديل سنة المستوى الأول لا يمس الثاني",(await page.innerText("#timetables")).includes("Old")&&(await page.innerText("#timetables")).includes("Comptabilité L2"));
    await page.reload();
    await page.waitForSelector("#group-1");
    s.check("استعادة مجموعتي الطالب بعد إعادة التحميل",await page.inputValue("#group-0")==="G2"&&await page.inputValue("#group-1")==="G1");
    await page.setViewportSize({width:320,height:810});
    await page.click("#language");
    s.check("جدولان على شاشة هاتف ضيقة",(await fits())&&await page.locator(".study-level").count()===2);
    await capture("student-dual");
    await page.click("#language");
    await go("/emplois");
    await page.waitForSelector("#track-switch");
    await page.waitForSelector(".schedule");
    s.check("توافق RT مع جداول RIT مع عزل DI والمستويات الأخرى",await page.evaluate(()=>{
      const matches=(window.UNEM_STUDY || window.UNEM_GATE).matchesStudyLevel;
      const rt={spec:"RT",level:"L2"},di={spec:"DI",level:"L2"};
      return matches(rt,"RIT","L2") && matches(rt,"RT","L2") && matches(di,"DI","L2") &&
        !matches(di,"RIT","L2") && !matches(rt,"DI","L2") && !matches(rt,"RIT","L1");
    }));
    const mine=await page.innerText("#results");
    s.check("صفحة الجداول تبدأ بالمستويين المسجلين",mine.includes("BA 1")&&mine.includes("Comptabilité L2")&&!/Other|Unrelated/.test(mine));
    await page.click("#track-switch");
    s.check("العودة إلى جميع الجداول متاحة",(await page.innerText("#results")).includes("Other"));
    officialOnly=true;
    await go("/student");
    await page.waitForSelector('.study-level a[href*="#page=7"]');
    s.check("وثيقة المعهد تُكمل المستوى الناقص وحده",(await page.innerText("#timetables")).includes("Finance")&&!(await page.locator('a[href*="#page=2"]').count()));
    delete account.enrollments;
    officialOnly=false;
    await page.setViewportSize({width:1366,height:844});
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
    await go("/");
    await page.waitForSelector("#student-link");
    s.check("يظل الإعداد القديم مخفيًا للطالب الموثق",!(await page.evaluate(()=>window.UNEM_GATE.membershipReady)));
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
    policy={admin_controlled:true,enabled:true,visible:true,newStudent:true};
    await go("/membership");
    await page.waitForSelector("#formBox",{state:"visible"});
    s.check("يُكمل المنتسب الجديد بياناته بعد قبول طلبه",!(await page.isVisible("#cardBox"))&&!(await page.isVisible("#requestBox")));
    policy={admin_controlled:true,enabled:false,visible:false,card_access:true};
    await go("/");
    await page.waitForSelector("#student-link");
    s.check("لا تتجاوز البطاقة إعداد الإخفاء",!(await page.evaluate(()=>window.UNEM_GATE.membershipReady)) && !(await page.isVisible("#membership-top-cta")));
    const beforeHidden=enrollments;
    await go("/membership");
    await page.waitForSelector("#student-link");
    s.check("المنتسب يعود للرئيسية دون جلب البطاقة",new URL(page.url()).pathname==="/" && enrollments===beforeHidden);
    policy={admin_controlled:true,enabled:true,visible:true,card_access:true,hide_at:new Date(Date.now()-60000).toISOString()};
    await go("/membership");
    await page.waitForSelector("#student-link");
    s.check("انتهاء موعد الظهور يحجب الرابط المباشر للمنتسب",enrollments===beforeHidden);
    policy={admin_controlled:true,enabled:true,visible:true,card_access:true};
    await go("/");
    await page.reload();
    await page.waitForSelector("#membership-top-cta",{state:"visible"});
    await page.click("#membership-top-cta");
    await page.waitForSelector("#downloadMembershipCard",{state:"visible"});
    await page.waitForFunction(()=>typeof document.querySelector("#downloadMembershipCard")?.onclick==="function");
    s.check("بطاقة المنتسب جاهزة دون طلب هاتف أو إكمال بيانات",!(await page.isVisible("#formBox"))&&!(await page.isVisible("#requestBox")));
    s.check("رسالة ترحيب بهوية الاتحاد",(await page.innerText("#state")).includes("UNEM ISCAE") && !(await page.innerText("#state")).includes("معلوماتك محفوظة"));
    const download=page.waitForEvent("download");
    await page.click("#downloadMembershipCard");
    s.check("تنزيل صورة البطاقة متاح دون طلب جديد",(await download).suggestedFilename().endsWith(".png"));
    const firstWelcome=await page.innerText("#state");
    await page.click("#languageToggle");
    const welcomes=[firstWelcome,await page.innerText("#state")];
    s.check("الترحيب بالعربية والفرنسية",welcomes.some(v=>v.includes("Bienvenue")) && welcomes.some(v=>v.includes("الاتحاد الوطني لطلبة موريتانيا")));
    await page.click("#languageToggle");
    policy={admin_controlled:true,enabled:false,visible:false,card_access:true};
    await page.evaluate(()=>window.dispatchEvent(new StorageEvent("storage",{key:"unem_membership_change"})));
    await page.waitForSelector("#student-link");
    s.check("إغلاق الصفحة المفتوحة مع بقاء حق البطاقة",!(await page.isVisible("#membership-top-cta")));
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
