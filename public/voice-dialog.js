import { el, button, strings } from "/voice-common.js?v=2027-1";
async function photo(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error();
  const img = new Image(),
    url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 50000000) throw Error();
    const c = el("canvas"),
      ctx = c.getContext("2d");
    for (const width of [1536, 1280, 960, 720]) {
      const ratio = Math.min(1, width / Math.max(img.naturalHeight, img.naturalWidth));
      c.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      c.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const value = c.toDataURL("image/jpeg", 0.83);
      if (value.length <= 640023 && value.startsWith("data:image/jpeg;base64,/9j/")) return value;
    }
    throw Error();
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function show({ request, refresh, unread, moderation, fr }) {
  const { t, labels, message, answer, fail } = strings(fr);
  const dialog = el("dialog", null, "sv-voice");
  dialog.id = "student-voice";
  dialog.dir = fr ? "ltr" : "rtl";
  dialog.setAttribute("aria-labelledby", "sv-title");
  const heading = el("div", null, "sv-heading"),
    title = el("h2", t("صوت الطالب", "Voix étudiante"));
  title.id = "sv-title";
  const close = button("×", () => dialog.close(), "sv-close");
  close.setAttribute("aria-label", t("إغلاق", "Fermer"));
  heading.append(title, close);
  const tabs = el("div", null, "sv-tabs"),
    form = el("form"),
    inbox = el("div"),
    banner = el("p", null, "sv-status");
  banner.setAttribute("role", "status");
  const sendTab = button(t("رسالة جديدة", "Nouveau message"), () => switchTo(false), "sv-tab");
  const inboxTab = button(t("رسائلي والردود", "Mes échanges"), () => switchTo(true), "sv-tab");
  const incoming = button(
    t("وصلك رد جديد · عرض", "Nouvelle réponse · Voir"),
    () => switchTo(true, true),
    "sv-action",
  );
  incoming.hidden = true;
  dialog.addEventListener("voice:new", () => {
    incoming.hidden = false;
  });
  dialog.addEventListener("voice:empty", () => {
    incoming.hidden = true;
  });
  tabs.append(sendTab, inboxTab);
  const pick = el("fieldset"),
    legend = el("legend", t("نوع الرسالة", "Type de message"));
  pick.append(legend);
  for (const [key, name] of Object.entries(labels)) {
    const label = el("label"),
      r = el("input");
    r.type = "radio";
    r.checked = key === "issue";
    r.name = "category";
    r.value = key;
    label.append(r, el("span", name));
    pick.append(label);
  }
  const description = el("label", t("رسالتك", "Votre message"), "sv-label");
  const area = el("textarea");
  area.name = "message";
  area.maxLength = 2000;
  area.rows = 4;
  area.required = true;
  area.dir = "auto";
  area.placeholder = t("اكتب التفاصيل هنا…", "Décrivez votre demande…");
  description.append(area);
  const input = el("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.hidden = true;
  const attach = button(
    t("＋ إرفاق صورة (اختياري)", "＋ Joindre une image (facultatif)"),
    () => input.click(),
    "sv-file",
  );
  const preview = el("img", null, "sv-attachment");
  preview.alt = t("معاينة الصورة", "Aperçu");
  preview.hidden = true;
  const remove = button(
    t("إزالة الصورة", "Retirer l’image"),
    () => {
      input.value = "";
      resetPhoto();
      resetKey();
    },
    "sv-minor",
  );
  remove.hidden = true;
  const submit = el("button", t("إرسال الرسالة", "Envoyer"), "sv-action");
  submit.type = "submit";
  form.append(pick, description, input, attach, preview, remove, submit);
  const alerts = el("section", null, "sv-moderation");
  alerts.setAttribute("aria-live", "polite");
  function showAlerts(notice) {
    alerts.replaceChildren();
    alerts.hidden = !notice;
    if (!notice) return;
    const latest = el("time", strings(fr).date(notice.at));
    latest.dateTime = notice.at;
    const seen = button(
      t("تحديد كمقروء", "Marquer comme lu"),
      async () => {
        seen.disabled = true;
        try {
          await request("ack_moderation", { id: notice.latest });
          if (seen.isConnected) showAlerts(null);
          refresh();
        } catch {
          seen.disabled = false;
          seen.textContent = fail;
        }
      },
      "sv-minor",
    );
    alerts.append(
      el("b", t("تنبيهات مشرفي جميع الغرف", "Alertes de modération")),
      el(
        "p",
        t("رسائل جديدة في صوت الطالب", "Nouveaux messages dans Voix étudiante") +
          " · " +
          notice.count,
      ),
      latest,
      seen,
    );
    // Moderating rooms does not confer access to names, photos or replies.
    if (typeof supabaseClient !== "undefined" && supabaseClient?.rpc) {
      Promise.resolve(supabaseClient.rpc("can_review_voice"))
        .then(({ data, error }) => {
          if (error || data !== true || !seen.isConnected) return;
          const link = el(
            "a",
            t("فتح الملاحظات والمشاكل", "Ouvrir les remarques et problèmes"),
            "sv-minor",
          );
          link.href = "/admin-feedback";
          alerts.append(link);
        })
        .catch(() => {});
    }
  }
  dialog.addEventListener("voice:moderation", (e) => showAlerts(e.detail));
  dialog.append(heading, alerts, tabs, banner, incoming, form, inbox);
  showAlerts(moderation);
  let image = null,
    version = 0,
    requestId,
    seq = 0,
    sending = false;
  function resetKey() {
    requestId = null;
  }
  form.oninput = resetKey;
  function resetPhoto() {
    version++;
    image = null;
    preview.removeAttribute("src");
    preview.hidden = true;
    remove.hidden = true;
    attach.disabled = false;
    submit.disabled = false;
  }
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    resetPhoto();
    resetKey();
    const v = version;
    attach.disabled = submit.disabled = true;
    banner.textContent = t("جارٍ تجهيز الصورة…", "Préparation…");
    try {
      const result = await photo(f);
      if (v !== version) return;
      image = result;
      preview.src = image;
      remove.hidden = preview.hidden = false;
      banner.textContent = "";
    } catch {
      input.value = "";
      banner.textContent = t(
        "اختر صورة JPG أو PNG أو WebP حتى 10 ميغابايت.",
        "Choisissez une image JPG, PNG ou WebP de 10 Mo maximum.",
      );
    } finally {
      if (v === version) submit.disabled = attach.disabled = false;
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (sending || submit.disabled) return;
    const text = area.value.trim();
    if (!text) {
      area.focus();
      banner.textContent = t("اكتب رسالتك أولًا.", "Saisissez un message.");
      return;
    }
    requestId ??= crypto.randomUUID();
    const category = new FormData(form).get("category");
    sending = true;
    for (const v of [pick, area, submit, attach, remove, inboxTab]) v.disabled = true;
    banner.textContent = t("جارٍ الإرسال…", "Envoi…");
    try {
      const r = await request("create", { category, message: text, image, request: requestId });
      if (!r?.id) throw Error();
      form.reset();
      resetKey();
      resetPhoto();
      switchTo(true);
      banner.textContent = t(
        "وصلت رسالتك إلى المشرفين. سنُشعرك عند الرد.",
        "Message transmis. Vous serez averti dès la réponse.",
      );
    } catch (err) {
      banner.textContent =
        err.message === "limit"
          ? t(
              "بلغت حد الإرسال لهذه الساعة. حاول لاحقًا.",
              "Limite horaire atteinte. Réessayez plus tard.",
            )
          : fail;
    } finally {
      sending = false;
      for (const v of [pick, area, submit, attach, remove, inboxTab]) v.disabled = false;
    }
  };
  async function load(only, before = null) {
    const v = ++seq;
    const status = el("p", t("جارٍ التحميل…", "Chargement…"));
    inbox.append(status);
    try {
      const rows = await request("list", { id: before, unread: only });
      if (!dialog.isConnected || v !== seq) return;
      if (!Array.isArray(rows)) throw Error();
      status.remove();
      if (!rows.length)
        inbox.append(el("p", t("لا توجد رسائل هنا بعد.", "Aucun message pour le moment.")));
      for (const row of rows.slice(0, 15)) {
        const card = message(row, (id) => request("image", { id }));
        card.dataset.voiceId = row.id;
        if (row.answer) {
          const panel = answer(row);
          if (!row.seen_at) {
            const read = button(t("عرض الرد الجديد", "Lire la réponse"), async () => {
              read.disabled = true;
              try {
                await request("read", { id: row.id });
                read.replaceWith(panel);
                refresh();
              } catch {
                read.disabled = false;
                read.textContent = fail;
              }
            });
            card.append(read);
          } else card.append(panel);
        } else card.append(el("small", t("بانتظار الرد", "En attente de réponse")));
        inbox.append(card);
      }
      if (rows.length > 15) {
        const next = button(
          t("عرض المزيد", "Voir plus"),
          () => {
            next.remove();
            load(only, rows[14].id);
          },
          "sv-minor",
        );
        inbox.append(next);
      }
    } catch {
      if (v === seq) status.replaceWith(button(fail, () => switchTo(true, only), "sv-minor"));
    }
  }
  function switchTo(history, only = false) {
    ++seq;
    banner.textContent = "";
    dialog.scrollTop = 0;
    sendTab.setAttribute("aria-pressed", String(!history));
    inboxTab.setAttribute("aria-pressed", String(history));
    form.hidden = history;
    inbox.hidden = !history;
    inbox.replaceChildren();
    if (history) {
      incoming.hidden = true;
      const toggle = button(
        only ? t("كل الرسائل", "Tous les messages") : t("الردود غير المقروءة", "Réponses non lues"),
        () => switchTo(true, !only),
        "sv-minor",
      );
      inbox.append(toggle);
      load(only);
    }
  }
  document.body.append(dialog);
  dialog.showModal();
  switchTo(unread > 0 || location.hash === "#feedback", unread > 0);
  return dialog;
}
