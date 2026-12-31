// Loaded only when the primary administrator opens the report. No student data in storage.
export function render(root, client, active, fr) {
  const t = (ar, french) => (fr ? french : ar);
  const el = (tag, text = "", cls = "") => {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  };
  function button(label, action, cls = "light") {
    const b = el("button", label, cls);
    b.type = "button";
    b.onclick = action;
    return b;
  }
  const css = el("link");
  css.rel = "stylesheet";
  css.href = "/admin-login-statistics.css?v=1";
  const zone = "Africa/Nouakchott";
  const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: zone, dateStyle: "short" });
  const hourFormat = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    timeStyle: "medium",
    hourCycle: "h23",
  });
  const day = (value) => dayFormat.format(new Date(value));
  const today = () => day(Date.now()).split("/").reverse().join("-");
  const format = (n) => n.toLocaleString("fr-FR");
  const students = t("الطلاب المختلفون", "Étudiants distincts");
  const visits = t("مرات الدخول", "Connexions");
  const scope = t("التخصص والمستوى", "Filière et niveau");
  const unspecified = t("غير محدد", "Non précisé");
  const levelName = (value) =>
    value?.replace("Sortants · Promo ", t("خريجو الدفعة ", "Sortants · Promo ")) || unspecified;
  const specName = (value) => value?.replace("MASTER_", "Master ") || unspecified;
  const name = (row) => [specName(row.spec), levelName(row.level)].join(" · ");
  root.dir = fr ? "ltr" : "rtl";
  const form = el("form");
  form.autocomplete = "off";
  const fields = el("fieldset");
  const grid = el("div", "", "lr-filters");
  function field(key, label, type, value) {
    const wrapper = el("label", label);
    const control = el(type === "select" ? "select" : "input");
    control.name = key;
    if (type !== "select") {
      control.type = type;
      control.defaultValue = value;
      control.dir = type === "search" ? "auto" : "ltr";
      control.required = type !== "search";
    } else {
      control.add(new Option(t("الكل", "Tous"), ""));
      for (const item of value) {
        const text = item === "Sortants" ? t("الخريجون", "Sortants") : specName(item);
        control.add(new Option(text, item));
      }
    }
    wrapper.append(control);
    grid.append(wrapper);
    return control;
  }

  const start = field("start", t("من تاريخ", "Du"), "date", today());
  const end = field("end", t("إلى تاريخ", "Au"), "date", today());
  const from = field("from", t("من الساعة", "De"), "time", "00:00");
  const to = field("to", t("إلى الساعة", "À"), "time", "23:59");
  const spec = field("spec", t("التخصص", "Filière"), "select", [
    "BA",
    "FC",
    "TCM",
    "GRH",
    "SAE",
    "IG",
    "MASTER_FC",
    "MASTER_IG",
  ]);
  const level = field("level", t("المستوى", "Niveau"), "select", [
    "L1",
    "L2",
    "L3",
    "M1",
    "M2",
    "Sortants",
  ]);
  const query = field("query", t("اسم الطالب أو رقم التسجيل", "Nom ou matricule"), "search", "");
  query.maxLength = 80;
  query.placeholder = t("بحث بالاسم أو الرقم", "Rechercher");
  const actions = el("div", "", "lr-actions");
  const apply = el("button", t("عرض الإحصائيات", "Afficher"));
  apply.type = "submit";
  actions.append(
    apply,
    button(t("اليوم", "Aujourd’hui"), () => {
      form.reset();
      start.value = end.value = today();
      form.requestSubmit();
    }),
    button(t("آخر 7 أيام", "7 derniers jours"), () => {
      end.value = today();
      start.value = new Date(Date.parse(end.value) - 6 * 86400000).toISOString().slice(0, 10);
      form.requestSubmit();
    }),
  );
  fields.append(grid, actions);
  form.append(fields);
  const status = el("p", "", "lr-notice");
  status.setAttribute("role", "status");
  const summary = el("div");
  const log = el("section", "", "lr-log");
  log.tabIndex = -1;
  root.replaceChildren(
    css,
    el("h2", t("إحصائيات دخول الطلاب", "Connexions étudiantes")),
    el(
      "p",
      t(
        "بتوقيت نواكشوط. يُطبّق الوقت على كل يوم في الفترة المختارة، حتى 93 يومًا.",
        "Heure de Nouakchott. Les heures s’appliquent à chaque jour de la période, jusqu’à 93 jours.",
      ),
      "lr-note",
    ),
    form,
    status,
    summary,
    log,
  );
  const note = el(
    "p",
    t(
      "يبدأ السجل عند تفعيل الإحصائيات. يُحتسب دخول الحساب المعتمد، بما فيه الدخول عند إنشائه. تُستبعد زيارات الضيوف وتحديثات الجلسة. يظهر طالب المستويين في كليهما ويُحتسب دخوله مرة واحدة في الإجمالي.",
      "Le suivi commence à l’activation. Chaque connexion validée compte, y compris à la création du compte. Les invités et les actualisations sont exclus. Une connexion liée à deux niveaux compte une fois dans le total.",
    ),
    "lr-note",
  );
  root.append(note);

  function breakdown(labels, rows) {
    const list = el("div", "", "lr-bars");
    const header = el("div", "", "lr-line lr-head");
    header.append(el("span", labels), el("span", visits), el("span", students));
    list.append(header);
    const max = rows.reduce((max, r) => Math.max(max, r.visits), 1);
    for (const r of rows) {
      const line = el("div", "", "lr-line");
      const title = el("div", r.title);
      title.dir = "auto";
      const bar = el("span", "", "lr-bar");
      bar.style.width = (100 * r.visits) / max + "%";
      title.append(bar);
      line.append(title, el("b", format(r.visits)), el("span", format(r.students)));
      list.append(line);
    }
    return list;
  }

  function drawSummary(data) {
    const counters = el("div", "", "lr-grid");
    const charts = el("div", "", "lr-grid lr-charts");
    const time = el("article"),
      groups = el("article");
    for (const [title, count] of [
      [students, data.students],
      [visits, data.visits],
    ]) {
      const box = el("article", title);
      box.append(el("strong", format(count)));
      counters.append(box);
    }
    summary.replaceChildren(counters);
    if (!data.visits) {
      summary.append(
        el(
          "p",
          t(
            "لا توجد عمليات دخول مطابقة لهذه الفترة والفلاتر.",
            "Aucune connexion ne correspond à ces critères.",
          ),
          "lr-empty",
        ),
      );
      return;
    }
    const byHour = t("بالساعة", "Par heure"),
      byDay = t("باليوم", "Par jour");
    const switcher = el("div", "", "lr-switch");
    const daily = button(byDay, () => showTime(false)),
      hourly = button(byHour, () => showTime(true));
    switcher.append(daily, hourly);
    function showTime(hours) {
      daily.setAttribute("aria-pressed", String(!hours));
      hourly.setAttribute("aria-pressed", String(hours));
      const rows = hours
        ? data.hours.map((r) => ({ ...r, title: String(r.hour).padStart(2, "0") + ":00" }))
        : data.days.map((r) => ({ ...r, title: day(r.day) })).reverse();
      time.replaceChildren(
        switcher,
        breakdown(hours ? t("الساعة", "Heure") : t("التاريخ", "Date"), rows),
      );
    }
    showTime(data.days.length <= 1);
    groups.append(
      el("h3", scope),
      breakdown(
        t("المسار", "Parcours"),
        data.groups.map((r) => ({ ...r, title: name(r) })),
      ),
    );
    charts.append(time, groups);
    summary.append(charts);
  }

  function drawLog(rows, next) {
    log.replaceChildren();
    if (!rows.length && !cursors.length) return;
    log.append(el("h3", t("سجل الدخول", "Historique des connexions")));
    const table = el("table");
    const head = table.createTHead().insertRow();
    const labels = [
      t("الطالب", "Étudiant"),
      t("رقم التسجيل", "Matricule"),
      scope,
      t("التاريخ", "Date"),
      t("الوقت", "Heure"),
    ];
    for (const label of labels) {
      const th = el("th", label);
      th.scope = "col";
      head.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      [
        row.name,
        row.reg,
        row.scopes.map(name).join(" / "),
        day(row.at),
        hourFormat.format(new Date(row.at)),
      ].forEach((value, i) => {
        const cell = tr.insertCell();
        cell.dataset.label = labels[i];
        cell.append(el("bdi", value));
      });
    }
    const nav = el("nav", "", "lr-actions");
    const back = button(t("السابق", "Précédent"), () => load(cursors.slice(0, -1)));
    back.disabled = cursors.length === 0;
    const forward = button(t("التالي", "Suivant"), () => load([...cursors, next]));
    forward.disabled = !next;
    nav.append(back, el("span", t("صفحة ", "Page ") + (cursors.length + 1)), forward);
    log.append(table, nav);
  }
  let params,
    cursors = [],
    busy = false;
  async function load(stack) {
    if (busy || !active()) return;
    busy = fields.disabled = true;
    const cursor = stack.at(-1);
    status.textContent = t("جارٍ تحميل الإحصائيات…", "Chargement…");
    log.replaceChildren();
    if (!cursor) summary.replaceChildren();
    try {
      const { data, error } = await client.rpc("admin_student_logins", {
        ...params,
        p_before_at: cursor?.at ?? null,
        p_before_id: cursor?.id ?? null,
      });
      if (!active()) return;
      if (error) throw error;
      if (!Array.isArray(data?.rows) || (!cursor && !data.summary)) throw Error();
      if (!cursor) drawSummary(data.summary);
      const changed = stack.length !== cursors.length;
      cursors = stack;
      drawLog(data.rows, data.next);
      status.textContent = "";
      if (changed) log.focus();
    } catch (error) {
      if (!active()) return;
      summary.replaceChildren();
      log.replaceChildren();
      const denied = error?.code === "42501";
      status.textContent = denied
        ? t("هذا السجل للمشرف الرئيسي فقط.", "Accès réservé à l’administrateur principal.")
        : ["PGRST202", "42883"].includes(error?.code)
          ? t(
              "لم يُفعّل تحديث الإحصائيات في قاعدة البيانات بعد.",
              "La mise à jour des statistiques n’est pas encore activée.",
            )
          : t("تعذّر تحميل السجل. أعد المحاولة.", "Chargement impossible. Réessayez.");
      if (!denied) status.append(button(t("إعادة المحاولة", "Réessayer"), () => load([])));
    } finally {
      busy = fields.disabled = false;
    }
  }
  form.oninput = () => {
    status.textContent = t(
      "اضغط عرض الإحصائيات لتطبيق التغييرات.",
      "Appuyez sur Afficher pour appliquer les critères.",
    );
    summary.replaceChildren();
    log.replaceChildren();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    const range = end.valueAsNumber - start.valueAsNumber;
    if (range < 0 || range > 92 * 86400000 || from.value > to.value) {
      summary.replaceChildren();
      log.replaceChildren();
      status.textContent = t(
        "تحقق من ترتيب التاريخ والوقت. الحد الأقصى 93 يومًا.",
        "Vérifiez les dates et les heures. La période est limitée à 93 jours.",
      );
      return;
    }
    params = {
      p_start: start.value,
      p_end: end.value,
      p_from: from.value,
      p_to: to.value,
      p_spec: spec.value || null,
      p_level: level.value || null,
      p_search: query.value.trim() || null,
    };
    load([]);
  };
  form.requestSubmit();
}
