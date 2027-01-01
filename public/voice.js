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
    moderation = null,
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
  css.href = "/voice.css?v=2027-4";
  document.head.append(css);
  const link = document.createElement("button");
  link.hidden = true;
  link.id = "voice-open";
  link.type = "button";
  link.setAttribute("aria-haspopup", "dialog");
  link.innerHTML =
    '<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14a4 4 0 0 1-4 4h-5l-6 4v-4a4 4 0 0 1-3-4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4zM7 9h8M7 13h5"/></svg><span></span><strong role="status"></strong>';
  if (home) home.after(link);
  else host.prepend(link);
  const french = () =>
    document.documentElement.lang === "fr" || localStorage.getItem("unem_lang") === "fr";
  // Render only for a verified global appointee whose current device needs setup.
  const enable = document.createElement("button");
  enable.id = "voice-device-enable";
  enable.type = "button";
  function deviceLabel() {
    enable.textContent = french()
      ? "Activer les notifications de modération sur cet appareil"
      : "تفعيل إشعارات الإشراف على هذا الجهاز";
  }
  enable.onclick = async () => {
    if (!current() || enable.disabled) return;
    if (!home) {
      location.assign("/#voice-device-enable");
      return;
    }
    enable.disabled = true;
    try {
      if (typeof nativeFcmSupported === "function" && nativeFcmSupported()) {
        window.AndroidNotifications.requestNotificationPermission();
        return;
      }
      if (!window.Notification || !navigator.serviceWorker || !window.PushManager) {
        window.alert(
          french()
            ? "Utilisez un navigateur compatible ou installez le site sur votre écran d’accueil."
            : "افتح المنصة في متصفح يدعم الإشعارات أو أضفها إلى الشاشة الرئيسية.",
        );
        return;
      }
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (permission !== "granted") {
        window.alert(
          french()
            ? "Autorisez les notifications dans les réglages du site."
            : "اسمح بالإشعارات من إعدادات الموقع في المتصفح ثم أعد المحاولة.",
        );
        return;
      }
      if (!current() || typeof subscribeToPush !== "function" || !(await subscribeToPush())) return;
      const sw = await navigator.serviceWorker.getRegistration("/");
      const sub = await sw?.pushManager?.getSubscription();
      if (!current() || !sub || !(await linkStudentPush(sub.endpoint))) throw Error("binding");
      if (typeof setPushIcon === "function") setPushIcon(true);
      enable.remove();
      refresh();
    } catch {
      if (current())
        window.alert(
          french()
            ? "Connexion de l’appareil impossible. Réessayez."
            : "تعذّر ربط هذا الجهاز بتنبيهات الإشراف. أعد المحاولة.",
        );
    } finally {
      enable.disabled = false;
    }
  };
  window.addEventListener("unem:push-linked", () => {
    if (current() && enable.isConnected) refresh();
  });
  function paint() {
    deviceLabel();
    link.querySelector("span").textContent = french() ? "Voix étudiante" : "صوت الطالب";
    const badge = link.querySelector("strong");
    badge.hidden = !unread && !moderation;
    badge.textContent = unread
      ? (french()
          ? unread === 1
            ? "Réponse · "
            : "Réponses · "
          : unread === 1
            ? "رد جديد · "
            : "ردود جديدة · ") + unread
      : "";
    if (moderation) {
      badge.textContent +=
        (unread ? " · " : "") + (french() ? "Alertes · " : "تنبيهات الإشراف · ") + moderation.count;
    }
  }
  const lang = new MutationObserver(paint);
  lang.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  function clear() {
    active = false;
    clearTimeout(timer);
    lang.disconnect();
    link.remove();
    enable.remove();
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
  async function dismissReply(tag = "student-voice") {
    try {
      const worker = await navigator.serviceWorker?.getRegistration();
      const replies = await worker?.getNotifications({ tag });
      for (const notice of replies || []) if (notice.tag === tag) notice.close();
    } catch {}
  }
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
    if (res.status === 403 && current()) {
      dismissReply();
      dismissReply("student-voice-moderation");
    }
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
      const cards = [...(dialog?.querySelectorAll("[data-voice-id]") || [])];
      const batch = cards.splice(0, 200);
      const check = async (group) => {
        const ids = group.map((card) => card.dataset.voiceId);
        const value = await request("badge", ids.length ? { ids } : {});
        if (Array.isArray(value?.visible)) {
          for (const card of group)
            if (!value.visible.includes(card.dataset.voiceId)) card.remove();
        }
        return value;
      };
      const v = await check(batch);
      while (cards.length && dialog?.open && current()) await check(cards.splice(0, 200));
      if (current() && Number.isInteger(v?.unread)) {
        const changed = v.unread > unread;
        if (!v.unread && (unread || link.hidden)) dismissReply();
        const previous = moderation;
        moderation = v.moderation?.count > 0 ? v.moderation : null;
        if (!moderation && (previous || link.hidden)) dismissReply("student-voice-moderation");
        if (
          dialog?.open &&
          (previous?.latest !== moderation?.latest || previous?.count !== moderation?.count)
        )
          dialog.dispatchEvent(new CustomEvent("voice:moderation", { detail: moderation }));
        link.hidden = false;
        if (
          v.moderator_device === false ||
          (v.moderator_device === true &&
            window.Notification?.permission !== "granted" &&
            typeof webPushSupported === "function" &&
            webPushSupported() &&
            !(typeof nativeFcmSupported === "function" && nativeFcmSupported()))
        ) {
          if (!enable.isConnected) link.after(enable);
        } else enable.remove();
        unread = v.unread;
        paint();
        if (!unread && dialog?.open) dialog.dispatchEvent(new CustomEvent("voice:empty"));
        if (changed && unread && dialog?.open) dialog.dispatchEvent(new CustomEvent("voice:new"));
      }
    } catch {
    } finally {
      busy = false;
      if (current() && !document.hidden)
        timer = setTimeout(refresh, dialog?.open ? 12000 : 50000 + Math.random() * 20000);
    }
  }
  async function open() {
    if (!current() || loading || link.hidden) return;
    if (dialog?.isConnected) return;
    loading = true;
    try {
      const { show } = await import("/voice-dialog.js?v=2027-3");
      if (!current()) return;
      dialog = show({ request, refresh, unread, moderation, fr: french() });
      refresh();
      dialog.addEventListener(
        "close",
        () => {
          dialog?.remove();
          dialog = null;
          if (["#feedback", "#voice-alerts"].includes(location.hash))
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
    if (["#feedback", "#voice-alerts"].includes(location.hash)) open();
  });
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("focus", () => {
    if (dialog?.open) refresh();
  });
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if (e.data?.type === "student-voice") refresh();
  });
  await refresh();
  if (["#feedback", "#voice-alerts"].includes(location.hash)) open();
})().catch(() => {});
