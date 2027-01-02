export async function render(root, client, active, fr) {
  const t = (ar, f) => (fr ? f : ar);
  function node(tag, label) {
    const n = document.createElement(tag);
    if (label) n.textContent = label;
    return n;
  }
  const heading = node("h1", t("تذييل المنصة", "Pied de page"));
  const form = node("form"),
    group = node("fieldset"),
    mode = node("select"),
    value = node("input"),
    destination = node("label"),
    kind = node("label", t("عند الضغط على MDA", "Au clic sur MDA"));
  mode.id = "footer-mode";
  for (const [id, label] of [
    ["name", t("عرض الاسم فقط", "Afficher le nom uniquement")],
    ["whatsapp", "WhatsApp"],
    ["link", t("فتح رابط", "Ouvrir un lien")],
  ])
    mode.add(new Option(label, id));
  kind.append(mode);
  value.dir = "ltr";
  value.maxLength = 2048;
  value.id = "footer-value";
  const save = node("button", t("حفظ الإعداد", "Enregistrer"));
  save.type = "submit";
  const message = node("p", t("جارٍ التحميل…", "Chargement…"));
  message.setAttribute("role", "status");
  group.append(kind, destination, save);
  group.disabled = true;
  form.append(group, message);
  root.replaceChildren(
    heading,
    node(
      "p",
      t(
        "يُطبّق الاختيار على الرئيسية والمجتمع والنتائج والجداول.",
        "Ce choix s’applique à l’accueil, à la communauté, aux résultats et aux emplois du temps.",
      ),
    ),
    form,
  );
  const cached = { name: "", whatsapp: "", link: "" };
  function refresh() {
    const tel = mode.value === "whatsapp";
    destination.hidden = mode.value === "name";
    value.disabled = destination.hidden;
    value.required = !value.disabled;
    value.type = tel ? "tel" : "url";
    value.placeholder = tel ? "+222…" : "https://…";
    value.value = cached[mode.value];
    destination.replaceChildren(
      tel
        ? t("رقم واتساب مع رمز البلد", "Numéro avec indicatif")
        : t("رابط HTTPS", "Adresse HTTPS"),
      value,
    );
    message.textContent = mode.value === "name" ? "MDA — Mohamed Dah Agove" : "";
  }
  mode.onchange = refresh;
  value.oninput = () => {
    cached[mode.value] = value.value;
    message.textContent = "";
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (group.disabled || !active()) return;
    const raw = value.value.trim();
    let target = "";
    try {
      if (mode.value === "whatsapp") {
        target = raw.replace(/[ ()-]/g, "").replace(/^\+/, "");
        if (!/^[1-9][0-9]{7,14}$/.test(target)) throw Error();
      } else if (mode.value === "link") {
        const url = new URL(raw);
        if (url.protocol !== "https:" || url.username || url.password) throw Error();
        target = url.href;
      }
    } catch {
      message.textContent = t(
        "تحقق من الرقم الدولي أو رابط HTTPS.",
        "Vérifiez le numéro international ou le lien HTTPS.",
      );
      return;
    }
    group.disabled = true;
    try {
      const { error } = await client.rpc("save_mda_footer", {
        p_mode: mode.value,
        p_value: target,
      });
      if (error) throw error;
      if (active())
        message.textContent = t(
          "حُفظ الإعداد. قد يستغرق ظهوره بضع ثوانٍ.",
          "Paramètre enregistré. Actualisation dans quelques secondes.",
        );
    } catch {
      message.textContent = t(
        "تعذّر الحفظ. تحقق من الصلاحية والقيمة.",
        "Échec de l’enregistrement. Vérifiez la valeur et vos droits.",
      );
    } finally {
      group.disabled = false;
    }
  };
  try {
    const { data, error } = await client.rpc("mda_footer");
    if (error || !data || !Object.hasOwn(cached, data.mode)) throw Error();
    if (!active()) return;
    mode.value = data.mode;
    cached[data.mode] = data.value || "";
    refresh();
    group.disabled = false;
  } catch {
    message.textContent = t(
      "تعذّر قراءة الإعداد. أعد تحميل الصفحة.",
      "Lecture impossible. Rechargez la page.",
    );
  }
}
