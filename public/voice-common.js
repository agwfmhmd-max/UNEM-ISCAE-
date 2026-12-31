export function el(tag, text, css) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (css) n.className = css;
  return n;
}
export function button(text, click, cls = "sv-action") {
  const b = el("button", text, cls);
  b.type = "button";
  b.onclick = click;
  return b;
}
export function strings(fr) {
  const t = (ar, f) => (fr ? f : ar);
  const labels = {
    issue: t("مشكلة", "Problème"),
    note: t("ملاحظة", "Remarque"),
    idea: t("اقتراح", "Suggestion"),
  };
  const fmt = new Intl.DateTimeFormat(fr ? "fr-FR" : "ar-MR-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
    hourCycle: "h23",
    timeZone: "Africa/Nouakchott",
  });
  const date = (value) => fmt.format(new Date(value));
  const fail = t("تعذّر إتمام العملية. حاول مجددًا.", "Opération impossible. Réessayez.");
  function message(row, fetchImage) {
    const box = el("article", null, "sv-message");
    const top = el("div", null, "sv-flex");
    top.append(el("b", labels[row.category], "sv-tag"), el("time", date(row.sent_at)));
    const content = el("p", row.message, "sv-text");
    content.dir = "auto";
    box.append(top, content);
    if (row.has_photo) {
      const label = t("عرض الصورة المرفقة", "Voir l’image jointe");
      const btn = button(
        label,
        async () => {
          btn.disabled = true;
          try {
            if (!image.src) {
              const data = await fetchImage(row.id);
              if (!data?.image?.startsWith("data:image/jpeg;base64,/9j/")) throw Error();
              image.src = data.image;
              await image.decode();
            }
            image.hidden = !image.hidden;
            btn.textContent = image.hidden ? label : t("إخفاء الصورة", "Masquer l’image");
          } catch {
            image.removeAttribute("src");
            btn.textContent = t("إعادة تحميل الصورة", "Réessayer");
          } finally {
            btn.disabled = false;
          }
        },
        "sv-minor",
      );
      const image = el("img", null, "sv-attachment");
      image.alt = t("صورة مرفقة", "Pièce jointe");
      image.hidden = true;
      box.append(btn, image);
    }
    return box;
  }
  function answer(row) {
    const panel = el("div", null, "sv-answer");
    const text = el("p", row.answer, "sv-text");
    text.dir = "auto";
    panel.append(
      el("b", t("رد المشرف", "Réponse de l’équipe")),
      el("time", date(row.answered_at)),
      text,
    );
    return panel;
  }
  return { t, labels, date, message, answer, fail };
}
