// No feedback UI, requests or message data until the login gate has verified this student.
(async () => {
  const gate = window.UNEM_GATE;
  const owner = await gate?.ready;
  if (!owner?.reg || owner.status !== "approved") return;
  const session = localStorage.getItem("unem_student_session_id"),
    token = localStorage.getItem("unem_community_token");
  let active = true,
    dialog,
    timer,
    busy = false,
    unread = 0,
    loading = false;
  const current = () =>
    active &&
    session &&
    token &&
    session === localStorage.getItem("unem_student_session_id") &&
    token === localStorage.getItem("unem_community_token") &&
    gate.student()?.reg === owner.reg;
  const home = document.getElementById("home-welcome"),
    host = home || document.querySelector("#dashboard");
  if (!current() || !host) return;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/voice.css?v=2027-1";
  document.head.append(css);
  const link = document.createElement("button");
  link.id = "voice-open";
  link.type = "button";
  link.setAttribute("aria-haspopup", "dialog");
  link.innerHTML =
    '<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14a4 4 0 0 1-4 4h-5l-6 4v-4a4 4 0 0 1-3-4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4zM7 9h8M7 13h5"/></svg><span></span><strong role="status"></strong>';
  if (home) home.after(link);
  else host.prepend(link);
  const french = () =>
    document.documentElement.lang === "fr" || localStorage.getItem("unem_lang") === "fr";
  function paint() {
    link.querySelector("span").textContent = french() ? "Voix étudiante" : "صوت الطالب";
    const badge = link.querySelector("strong");
    badge.hidden = !unread;
    badge.textContent = unread
      ? (french()
          ? unread === 1
            ? "Réponse · "
            : "Réponses · "
          : unread === 1
            ? "رد جديد · "
            : "ردود جديدة · ") + unread
      : "";
  }
  const lang = new MutationObserver(paint);
  lang.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  function clear() {
    active = false;
    clearTimeout(timer);
    lang.disconnect();
    link.remove();
    dialog?.close();
    dialog?.remove();
    dialog = null;
  }
  window.addEventListener("pagehide", clear, { once: true });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  window.addEventListener("storage", () => {
    if (!current()) clear();
  });
  window.addEventListener("unem:student", (e) => {
    if (e.detail?.reg !== owner.reg || !current()) clear();
  });
  async function request(action, args = {}) {
    if (!current()) {
      clear();
      throw Error("session");
    }
    const res = await fetch("/api/feedback", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...args, action, token, session }),
      signal: AbortSignal.timeout(18000),
    });
    if (!current() || res.status === 403) {
      clear();
      throw Error("session");
    }
    const value = await res.json();
    if (!res.ok) throw Error(value.error || "failed");
    return value;
  }
  async function refresh() {
    clearTimeout(timer);
    if (busy || !current() || document.hidden) return;
    busy = true;
    try {
      const v = await request("badge");
      if (current() && Number.isInteger(v?.unread)) {
        const changed = v.unread > unread;
        unread = v.unread;
        paint();
        if (changed && unread && dialog?.open) dialog.dispatchEvent(new CustomEvent("voice:new"));
      }
    } catch {
    } finally {
      busy = false;
      if (current() && !document.hidden) timer = setTimeout(refresh, 50000 + Math.random() * 20000);
    }
  }
  async function open() {
    if (!current() || loading) return;
    if (dialog?.isConnected) return;
    loading = true;
    try {
      const { show } = await import("/voice-dialog.js?v=2027-1");
      if (!current()) return;
      dialog = show({ request, refresh, unread, fr: french() });
      dialog.addEventListener(
        "close",
        () => {
          dialog?.remove();
          dialog = null;
          if (location.hash === "#feedback")
            history.replaceState(null, "", location.pathname + location.search);
          if (current()) refresh();
        },
        { once: true },
      );
    } catch {
      if (current())
        window.alert(french() ? "Réessayez dans un instant." : "تعذّر الفتح. حاول مجددًا.");
    } finally {
      loading = false;
    }
  }
  link.onclick = open;
  paint();
  window.addEventListener("hashchange", () => {
    if (location.hash === "#feedback") open();
  });
  document.addEventListener("visibilitychange", refresh);
  await refresh();
  if (location.hash === "#feedback") open();
})().catch(() => {});
