// One preview, one atomic write. Never download the student directory to the browser.
export function render(root, client, active, fr) {
  const t = (ar, french) => (fr ? french : ar);
  const el = (tag, text = "", cls = "") => {
    const n = document.createElement(tag);
    n.className = cls;
    n.textContent = text;
    return n;
  };
  const button = (text, type = "button", cls = "") => {
    const n = el("button", text, cls);
    n.type = type;
    return n;
  };
  const card = el("form", "", "box");
  const fields = el("fieldset");
  const grid = el("div", "", "rm-grid");
  const make = (name, label, tag = "select") => {
    const box = el("label", label);
    const field = el(tag);
    field.name = name;
    field.required = true;
    box.append(field);
    grid.append(box);
    return field;
  };
  const reg = make("reg", t("رقم تسجيل الطالب", "Matricule"), "input");
  reg.dir = "ltr";
  reg.autocomplete = "off";
  reg.placeholder = "I21000";
  reg.maxLength = 12;
  reg.pattern = "[Ii][0-9]{5}";
  const kind = make("kind", t("نطاق الإشراف", "Périmètre"));
  const spec = make("spec", t("التخصص", "Filière"));
  const level = make("level", t("المستوى", "Niveau"));
  const single = make("room", t("الغرفة", "Salon"));
  const labels = {
    class: t("تخصص ومستوى", "Filière et niveau"),
    level: t("كل غرف مستوى", "Tous les salons d’un niveau"),
    spec: t("كل غرف تخصص", "Tous les salons d’une filière"),
    one: t("غرفة واحدة", "Un seul salon"),
    all: t("جميع غرف المجتمع", "Tous les salons de la communauté"),
  };
  for (const [value, label] of Object.entries(labels)) kind.add(new Option(label, value));
  const roomLabel = (room) => {
    const [type, a, b] = room.split(":");
    if (type === "general") return t("الغرفة العامة", "Salon général");
    if (type === "sortants") return t("الخريجون · دفعة ", "Sortants · Promo ") + a;
    if (type === "class") return a.replace("MASTER_", "Master ") + " · " + b;
    if (type === "level" || type === "spec")
      return labels[type] + " · " + a.replace("MASTER_", "Master ");
    return room;
  };
  function title(key) {
    if (key.startsWith("one:")) {
      const id = key.slice(4);
      return (
        labels.one +
        " · " +
        (id.startsWith("spec:")
          ? t("التخصص ", "Filière ") + id.slice(5)
          : id.startsWith("level:")
            ? t("المستوى ", "Niveau ") + id.slice(6)
            : roomLabel(id))
      );
    }
    return labels[key] || roomLabel(key);
  }
  const preview = button(
    t("التحقق من الطالب والغرف", "Vérifier l’étudiant et les salons"),
    "submit",
  );
  const notice = el("p", "", "message");
  notice.setAttribute("role", "status");
  const review = el("div", "", "review");
  const list = el("div", "", "assignments");
  const search = el("input");
  search.type = "search";
  search.placeholder = t("بحث بالاسم أو الرقم أو النطاق", "Nom, matricule ou périmètre");
  search.setAttribute("aria-label", search.placeholder);
  const heading = el("h2");
  const reload = button(t("تحديث", "Actualiser"), "button", "secondary");
  const toolbar = el("div", "", "toolbar");
  toolbar.append(heading, reload);
  fields.append(
    grid,
    el(
      "p",
      t(
        "يشمل التفويض الغرف المحددة فقط. لا يمنح الوصول إلى الرسائل الخاصة أو مجموعات الدراسة المغلقة أو لوحة الإدارة.",
        "Le mandat exclut les messages privés, les groupes d’étude fermés et la gestion de la plateforme.",
      ),
      "note",
    ),
    preview,
  );
  card.append(fields, notice, review);
  const assigned = el("section", "", "box");
  assigned.append(toolbar, search, list);
  root.replaceChildren(el("h1", t("مشرفو الغرف", "Modérateurs des salons")), card, assigned);
  let catalogue = [],
    rules = [],
    busy = false,
    loaded = false;
  function visibility(n, v) {
    n.parentElement.hidden = !v;
    n.disabled = !v;
  }
  function update() {
    const k = kind.value;
    visibility(spec, k === "class" || k === "spec");
    visibility(level, k === "class" || k === "level");
    visibility(single, k === "one");
    const last = level.value;
    const choices = [
      ...new Set(
        catalogue
          .filter((r) => r.startsWith(k === "class" ? "class:" + spec.value + ":" : "class:"))
          .map((r) => r.split(":")[2]),
      ),
    ];
    level.replaceChildren(...choices.map((x) => new Option(x, x)));
    if (choices.includes(last)) level.value = last;
    review.replaceChildren();
    notice.textContent = "";
  }
  const key = () =>
    kind.value === "class"
      ? "class:" + spec.value + ":" + level.value
      : kind.value === "spec"
        ? "spec:" + spec.value
        : kind.value === "level"
          ? "level:" + level.value
          : kind.value === "one"
            ? "one:" + single.value
            : "all";
  function draw() {
    const q = search.value.trim().toLowerCase();
    const rows = rules.filter((r) =>
      [r.reg, r.name, title(r.key)].join(" ").toLowerCase().includes(q),
    );
    heading.textContent = t("التفويضات", "Mandats") + " (" + rows.length + ")";
    list.replaceChildren();
    if (!rows.length)
      list.append(el("p", t("لا توجد تفويضات مطابقة.", "Aucun mandat correspondant."), "note"));
    let offset = 0;
    function more() {
      for (const row of rows.slice(offset, offset + 25)) {
        const item = el("div", "", "grant"),
          info = el("div");
        const name = el("bdi", row.name + " · " + row.reg);
        info.append(name, el("p", title(row.key) + " · " + row.total, "note"));
        const remove = button(t("سحب التفويض", "Retirer"), "button", "danger");
        remove.onclick = () => {
          if (
            busy ||
            !confirm(
              t("سحب هذا التفويض فقط؟", "Retirer uniquement ce mandat ?") +
                "\n" +
                row.name +
                " · " +
                row.reg +
                "\n" +
                title(row.key),
            )
          )
            return;
          write("revoke", row.reg, row.key, row.account);
        };
        item.append(info, remove);
        list.append(item);
      }
      offset += 25;
      if (offset < rows.length) {
        const next = button(t("عرض المزيد", "Voir plus"), "button", "secondary");
        next.onclick = () => {
          next.remove();
          more();
        };
        list.append(next);
      }
    }
    more();
  }
  async function rpc(action, reg = "", key = "", confirmId = null) {
    const { data, error } = await client.rpc("admin_room_scopes", {
      p_action: action,
      p_reg: reg,
      p_key: key,
      p_confirm: confirmId,
    });
    if (error) throw error;
    if (!data || !active()) throw Error();
    return data;
  }
  async function load() {
    const result = await rpc("list");
    if (!Array.isArray(result.rooms) || !Array.isArray(result.assignments)) throw Error();
    catalogue = result.rooms;
    rules = result.assignments;
    const oldSpec = spec.value,
      oldRoom = single.value;
    spec.replaceChildren(
      ...catalogue
        .filter((x) => x.startsWith("spec:"))
        .map((x) => new Option(x.slice(5).replace("MASTER_", "Master "), x.slice(5))),
    );
    single.replaceChildren(
      ...catalogue.map((x) => new Option(title("one:" + x).slice(labels.one.length + 3), x)),
    );
    if (oldSpec) spec.value = oldSpec;
    if (catalogue.includes(oldRoom)) single.value = oldRoom;
    update();
    draw();
    loaded = true;
  }
  async function perform(task) {
    if (busy || !active()) return;
    busy = fields.disabled = reload.disabled = true;
    assigned.inert = true;
    review.replaceChildren();
    notice.textContent = t("جارٍ التحقق…", "Vérification…");
    try {
      await task();
    } catch (e) {
      if (!active()) return;
      if (e.code === "42501") {
        root.replaceChildren(
          el(
            "p",
            t("تحتاج إلى صلاحية إدارة مشرفي الغرف.", "Droit de gestion des modérateurs requis."),
          ),
        );
        return;
      }
      notice.textContent =
        e.code === "PGRST202" || e.code === "42883"
          ? t(
              "يلزم تطبيق تحديث صلاحيات الغرف على قاعدة المنصة.",
              "Installez la mise à jour SQL des salons.",
            )
          : ["student_not_found", "banned"].includes(e.message)
            ? t(
                "لا يوجد حساب معتمد متاح بهذا الرقم.",
                "Aucun compte approuvé disponible pour ce matricule.",
              )
            : t(
                "تعذّر إكمال التحقق. حدّث القائمة قبل إعادة المحاولة.",
                "Actualisez la liste avant de réessayer.",
              );
    } finally {
      busy = reload.disabled = assigned.inert = false;
      fields.disabled = !loaded;
    }
  }
  function write(action, number, scope, id) {
    perform(async () => {
      const response = await rpc(action, number, scope, id);
      if (!response.ok) throw Error();
      loaded = false;
      rules = [];
      list.replaceChildren();
      reg.value = "";
      await load();
      notice.textContent =
        action === "grant"
          ? t("تم حفظ التفويض.", "Mandat enregistré.")
          : t("تم سحب التفويض المحدد.", "Mandat retiré.");
    });
  }
  card.oninput = () => {
    review.replaceChildren();
    notice.textContent = "";
  };
  kind.onchange = spec.onchange = update;
  search.oninput = draw;
  reload.onclick = () => perform(load);
  card.onsubmit = (e) => {
    e.preventDefault();
    const number = reg.value.trim().toUpperCase(),
      scope = key();
    perform(async () => {
      const match = await rpc("preview", number, scope);
      if (
        !match.account ||
        !match.rooms?.length ||
        number !== match.reg.toUpperCase() ||
        scope !== key()
      )
        throw Error();
      notice.textContent = "";
      const summary = el("details"),
        confirm = button(t("تأكيد التعيين", "Confirmer la désignation"));
      summary.append(
        el("summary", title(scope) + " · " + match.rooms.length + " " + t("غرفة", "salon(s)")),
      );
      const items = el("ul");
      for (const room of match.rooms)
        items.append(el("li", title("one:" + room).slice(labels.one.length + 3)));
      summary.append(items);
      confirm.onclick = () => {
        if (key() === scope && number === reg.value.trim().toUpperCase())
          write("grant", number, scope, match.account);
      };
      review.append(el("bdi", match.name + " · " + number), summary, confirm);
      confirm.focus();
    });
  };
  perform(load);
}
