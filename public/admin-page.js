const root = document.querySelector("#panel");
const state = document.querySelector("#state");
const { page, url, anon } = document.body.dataset;
const fr = localStorage.getItem("unem_lang") === "fr";
const t = (ar, french) => (fr ? french : ar);
document.documentElement.lang = fr ? "fr" : "ar";
document.documentElement.dir = fr ? "ltr" : "rtl";
document.body.classList.toggle("dark-mode", localStorage.getItem("unem_theme") === "dark");
document.querySelector("#home").textContent = t("الرئيسية", "Accueil");
const language = document.querySelector("#language");
language.textContent = t("FR", "عربي");
language.onclick = () => {
  localStorage.setItem("unem_lang", t("fr", "ar"));
  location.reload();
};
state.textContent = t("جارٍ التحقق من الصلاحيات…", "Vérification des droits…");
const denied = t(
  "هذه الصفحة مخصّصة للمشرف الرئيسي ومن يفوّضه.",
  "Page réservée à l’administrateur principal et aux personnes autorisées.",
);
const failed = t("تعذّر التحقق. أعد تحميل الصفحة.", "Vérification impossible. Rechargez la page.");
let owner,
  closed = false;
function clear(message) {
  closed = true;
  root.replaceChildren();
  root.hidden = true;
  state.textContent = message;
  state.hidden = false;
  document.title = "UNEM ISCAE";
}
window.addEventListener("pagehide", () => clear(""));
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});

// Match the portal's storage fallback for browsers with a full local storage quota.
const storage = {
  getItem(key) {
    try {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    } catch {}
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      localStorage.setItem(key, value);
      sessionStorage.removeItem(key);
    } catch {
      sessionStorage.setItem(key, value);
    }
  },
  removeItem(key) {
    try {
      localStorage.removeItem(key);
    } catch {}
    try {
      sessionStorage.removeItem(key);
    } catch {}
  },
};
async function open() {
  const client = window.supabase.createClient(url, anon, {
    auth: { storage, detectSessionInUrl: false },
  });
  const session = (await client.auth.getSession()).data.session;
  if (!session?.user?.id) return clear(denied);
  owner = session.user.id;
  client.auth.onAuthStateChange((event, next) => {
    if (event === "SIGNED_OUT" || next?.user?.id !== owner) clear(denied);
  });
  let checking = false;
  async function check() {
    if (checking || closed || document.hidden) return;
    checking = true;
    try {
      const { data, error } = await client.rpc("get_my_role");
      if (error) return clear(failed);
      const right = {
        logins: "view_student_logins",
        rooms: "manage_room_scopes",
        footer: "manage_footer",
        feedback: "manage_feedback",
      }[page];
      if (!right) return clear(denied);
      if (data !== "admin") {
        const result = page === "feedback" ? await client.rpc("can_review_voice") : await client.rpc("portal_allowed", { p_right: right });
        if (result.error || result.data !== true) return clear(result.error ? failed : denied);
      }
      if (closed || !root.hidden) return;
      if (page === "feedback") {
        const view = await import("/admin-feedback.js?v=2027-2");
        if (closed) return;
        document.title = t("الملاحظات والمشاكل", "Remarques et problèmes") + " | UNEM ISCAE";
        state.hidden = true;
        root.hidden = false;
        view.render(root,client,()=>!closed && root.isConnected,fr,()=>clear(denied),data === "admin");
        return;
      }
      const logins = page === "logins";
      const footer = page === "footer";
      const view = footer
        ? await import("/admin-footer.js?v=2027")
        : logins
          ? await import("/admin-login-statistics.js?v=2027-rt-di")
          : await import("/admin-room-scopes.js?v=2027");
      if (closed) return;
      document.title =
        (footer
          ? t("تذييل المنصة", "Pied de page")
          : logins
            ? t("إحصائيات دخول الطلاب", "Connexions étudiantes")
            : t("مشرفو الغرف", "Modérateurs des salons")) + " | UNEM ISCAE";
      const mount = document.createElement("div");
      mount.id = footer ? "footer-admin" : logins ? "login-report" : "room-admin";
      const link = document.createElement("a");
      link.className = "section-link";
      link.href = logins ? "/admin-rooms" : "/admin-logins";
      link.textContent = logins
        ? t("إدارة مشرفي الغرف", "Modération des salons")
        : t("إحصائيات الدخول", "Connexions");
      if (data === "admin" && !footer) root.replaceChildren(link, mount);
      else root.replaceChildren(mount);
      state.hidden = true;
      root.hidden = false;
      view.render(mount, client, () => !closed && mount.isConnected, fr);
    } catch {
      clear(failed);
    } finally {
      checking = false;
    }
  }
  document.addEventListener("visibilitychange", check);
  const timer = setInterval(check, 60000 + Math.random() * 15000);
  window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
  await check();
}
open().catch(() => clear(failed));
