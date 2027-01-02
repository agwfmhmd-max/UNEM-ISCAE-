import { el, button, strings } from "/voice-common.js?v=2027-1";

export function render(root, client, active, fr, deny, main = false) {
  const { t, labels, message, answer, fail } = strings(fr);
  const styles = el("link");
  styles.rel = "stylesheet";
  styles.href = "/voice.css?v=2027-2";
  document.head.append(styles);
  root.classList.add("sv-admin");
  const title = el("h1", t("الملاحظات والمشاكل", "Remarques et problèmes"));
  const controls = el("div", null, "sv-flex"),
    list = el("div"),
    status = el("p", null, "sv-status");
  status.setAttribute("role", "status");
  function select(name, options) {
    const field = el("select");
    field.setAttribute("aria-label", name);
    for (const [key, label] of Object.entries(options)) field.add(new Option(label, key));
    field.onchange = () => load();
    return field;
  }
  const filter = select(t("الحالة", "État"), {
    all: t("كل الرسائل", "Tous les messages"),
    waiting: t("بانتظار الرد", "En attente"),
    answered: t("تم الرد", "Traités"),
  });
  const category = select(t("النوع", "Type"), { "": t("كل الأنواع", "Tous les types"), ...labels });
  controls.append(
    filter,
    category,
    button(t("تحديث", "Actualiser"), () => load()),
  );
  root.replaceChildren(title, controls, status, list);
  let sequence = 0;
  async function review(action, args) {
    const { data, error } = await client.rpc("review_voice", { p_action: action, ...args });
    if (error?.code === "42501") deny();
    if (error || !active()) throw Error();
    return data;
  }
  function card(row) {
    const item = message(row, (id) => review("image", { p_id: id }));
    const owner = el("div", null, "sv-owner sv-flex"),
      name = el("strong", row.name);
    name.dir = "auto";
    const identity = el("small", [row.reg, row.spec, row.level].filter(Boolean).join(" · "));
    identity.dir = "ltr";
    owner.append(name, identity);
    item.dataset.voiceId = row.id;
    if (main) {
      const remove = button(
        t("حذف للجميع", "Supprimer pour tous"),
        async () => {
          if (
            !active() ||
            remove.disabled ||
            !confirm(
              t(
                "حذف الرسالة وصورتها والرد عليها نهائيًا لدى الجميع؟",
                "Supprimer définitivement le message, la photo et la réponse pour tous ?",
              ),
            )
          )
            return;
          remove.disabled = true;
          try {
            const { data, error } = await client.rpc("student_owner", {
              p_action: "delete_voice",
              p_args: { id: row.id },
            });
            if (error?.code === "42501") return deny();
            if (error || typeof data?.deleted !== "boolean") throw Error();
            item.remove();
            status.textContent = t("حُذفت الرسالة للجميع.", "Message supprimé pour tous.");
          } catch {
            status.textContent = fail;
            remove.disabled = false;
          }
        },
        "sv-danger",
      );
      owner.append(remove);
    }
    item.prepend(owner);
    if (row.answer) {
      item.append(
        answer(row),
        el(
          "small",
          row.seen_at
            ? t("قرأ الطالب الرد", "Réponse lue")
            : t("لم يقرأ الطالب الرد بعد", "Réponse non lue"),
        ),
      );
      return item;
    }
    if (row.inactive) {
      item.append(
        el(
          "small",
          t("استقبال الردود متوقف لهذا الطالب.", "Réponses suspendues pour cet étudiant."),
        ),
      );
      return item;
    }
    const form = el("form"),
      label = el("label", t("الرد على الطالب", "Répondre à l’étudiant"), "sv-label");
    const text = el("textarea");
    text.rows = 2;
    text.maxLength = 2000;
    text.required = true;
    text.dir = "auto";
    label.append(text);
    const send = el("button", t("إرسال الرد", "Envoyer la réponse"), "sv-action");
    send.type = "submit";
    const notice = el("p", null, "sv-status");
    notice.setAttribute("role", "status");
    form.append(label, send, notice);
    item.append(form);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (send.disabled || !active()) return;
      const value = text.value.trim();
      if (!value) {
        text.focus();
        return;
      }
      send.disabled = text.disabled = true;
      notice.textContent = t("جارٍ إرسال الرد…", "Envoi de la réponse…");
      try {
        const token = (await client.auth.getSession()).data.session?.access_token;
        if (!active() || !item.isConnected) return;
        if (!token) return deny();
        const response = await fetch("/api/feedback", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ action: "reply", id: row.id, message: value }),
          signal: AbortSignal.timeout(19000),
        });
        if (!active() || !item.isConnected) return;
        if (response.status === 403) return deny();
        if (response.status === 409) {
          form.replaceWith(
            button(
              t("سبق الردّ. حدّث القائمة لعرض الرد.", "Déjà traité. Actualisez la liste."),
              () => load(),
              "sv-minor",
            ),
          );
          return;
        }
        const result = await response.json();
        if (!response.ok || !result?.ok) throw Error();
        notice.textContent = result.delivered
          ? t("أُرسل الرد وإشعار الجهاز.", "Réponse et notification envoyées.")
          : t(
              "وصل الرد إلى صندوق الطالب داخل المنصة.",
              "Réponse transmise dans la messagerie de l’étudiant.",
            );
        form.replaceWith(
          answer({ ...row, answer: value, answered_at: result.answered_at }),
          notice,
        );
      } catch {
        notice.textContent = fail;
        send.disabled = text.disabled = false;
      }
    };
    return item;
  }
  async function load(cursor = null) {
    const current = ++sequence;
    if (!cursor) list.replaceChildren();
    status.textContent = t("جارٍ التحميل…", "Chargement…");
    try {
      const rows = await review("list", {
        p_id: cursor,
        p_category: category.value || null,
        p_filter: filter.value,
      });
      if (sequence !== current) return;
      if (!Array.isArray(rows)) throw Error();
      status.textContent =
        !cursor && !rows.length ? t("لا توجد رسائل مطابقة.", "Aucun message correspondant.") : "";
      list.append(...rows.slice(0, 25).map(card));
      if (rows.length > 25) {
        const more = button(
          t("عرض المزيد", "Voir plus"),
          () => {
            more.remove();
            load(rows[24].id);
          },
          "sv-minor",
        );
        list.append(more);
      }
    } catch {
      if (active() && current === sequence) status.textContent = fail;
    }
  }
  // Only reconcile IDs so that unrelated, unsent replies stay intact.
  let syncing = false;
  async function reconcile() {
    if (!active()) {
      clearInterval(timer);
      window.removeEventListener("focus", reconcile);
      document.removeEventListener("visibilitychange", reconcile);
      return;
    }
    if (syncing || document.hidden) return;
    syncing = true;
    try {
      const cards = [...list.querySelectorAll("[data-voice-id]")];
      while (cards.length && active()) {
        const group = cards.splice(0, 200);
        const ids = await review("visible", {
          p_reply: JSON.stringify(group.map((c) => c.dataset.voiceId)),
        });
        if (Array.isArray(ids))
          for (const card of group) if (!ids.includes(card.dataset.voiceId)) card.remove();
      }
    } catch {
      if (active()) status.textContent = fail;
    } finally {
      syncing = false;
    }
  }
  const timer = setInterval(reconcile, 12000);
  window.addEventListener("focus", reconcile);
  document.addEventListener("visibilitychange", reconcile);
  load();
}
