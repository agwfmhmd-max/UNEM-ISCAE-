// Loaded only after the administrator or delegate opens the report. No student data in storage.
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
  css.href = "/admin-login-statistics.css?v=2027";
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
    "RT",
    "DI",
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
    button(t("مسح الفلاتر", "Réinitialiser"), () => {
      form.reset();
      start.value = end.value = today();
      form.requestSubmit();
    }),
    button(t("اليوم", "Aujourd’hui"), () => {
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

  // Two aligned series, one data request. Zero-fill missing buckets in Mauritanian local time.
  function timeChart(rows, hours) {
    const first = hours ? +params.p_from.slice(0, 2) : Date.parse(params.p_start);
    const last = hours ? +params.p_to.slice(0, 2) : Date.parse(params.p_end);
    const index = new Map(rows.map((r) => [hours ? r.hour : Date.parse(r.day), r]));
    const series = [];
    for (let k = first; k <= last; k += hours ? 1 : 86400000) {
      const r = index.get(k);
      series.push({
        title: hours ? String(k).padStart(2, "0") + ":00" : day(k),
        visits: r?.visits || 0,
        students: r?.students || 0,
      });
    }
    const wrap = el("div", "", "lr-plot");
    const legend = el("div", "", "lr-key");
    legend.append(el("span", visits), el("span", students));
    const graph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    graph.setAttribute("viewBox", "0 0 460 210");
    graph.setAttribute("role", "img");
    graph.setAttribute(
      "aria-label",
      hours
        ? t("حركة الدخول بالساعة", "Connexions par heure")
        : t("حركة الدخول باليوم", "Connexions par jour"),
    );
    graph.style.direction = "ltr";
    function shape(tag, attrs, text) {
      const n = document.createElementNS(graph.namespaceURI, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (text !== undefined) n.textContent = text;
      graph.append(n);
      return n;
    }
    const peak = Math.max(1, ...series.map((x) => x.visits));
    const step = Math.ceil(peak / 4),
      max = step * 4;
    const xs = (i) => (series.length === 1 ? 242 : 48 + (392 * i) / (series.length - 1));
    const ys = (n) => 174 - (n * 155) / max;
    for (let i = 0; i <= 4; i++) {
      const y = ys(step * i);
      shape("path", {
        d: "M45 " + y + " H442",
        stroke: "currentColor",
        opacity: ".16",
        "stroke-dasharray": i ? "3 4" : "0",
      });
      shape("text", { x: 39, y: y + 4, "text-anchor": "end" }, format(step * i));
    }
    const labels = Math.min(5, series.length);
    for (let i = 0; i < labels; i++) {
      const idx = Math.round(((series.length - 1) * i) / Math.max(1, labels - 1));
      shape("text", { x: xs(idx), y: 199, "text-anchor": "middle" }, series[idx].title.slice(0, 5));
    }
    const colors = ["#15805a", "#d3901f"];
    const colWidth = Math.min(32, 250 / series.length);
    series.forEach((r, i) => {
      if (r.visits)
        shape("rect", {
          x: xs(i) - colWidth / 2,
          y: ys(r.visits),
          width: colWidth,
          height: 174 - ys(r.visits),
          rx: Math.min(4, colWidth / 2),
          fill: colors[0],
        });
    });
    shape("polyline", {
      points: series.map((r, i) => xs(i) + "," + ys(r.students)).join(" "),
      fill: "none",
      stroke: colors[1],
      "stroke-width": 3,
      "stroke-linejoin": "round",
    });
    series.forEach((r, i) => {
      if (r.students)
        shape("circle", {
          cx: xs(i),
          cy: ys(r.students),
          r: series.length > 50 ? 2 : 3.5,
          fill: colors[1],
        });
    });
    const marker = shape("line", {
      y1: 12,
      y2: 177,
      stroke: "currentColor",
      "stroke-dasharray": "4 4",
      opacity: ".64",
    });
    const info = el("output");
    const cursor = el("input", "", "lr-slider");
    cursor.type = "range";
    cursor.min = "0";
    cursor.max = series.length - 1;
    cursor.setAttribute("aria-label", t("استعراض نقاط الرسم", "Parcourir le graphique"));
    cursor.dir = "ltr";
    cursor.hidden = series.length === 1;
    function show(i) {
      const r = series[i];
      cursor.value = i;
      marker.setAttribute("x1", xs(i));
      marker.setAttribute("x2", xs(i));
      info.textContent =
        r.title +
        " · " +
        visits +
        " " +
        format(r.visits) +
        " · " +
        students +
        " " +
        format(r.students);
      cursor.setAttribute("aria-valuetext", info.textContent);
    }
    cursor.oninput = () => show(+cursor.value);
    graph.onpointermove = graph.onpointerdown = (e) => {
      const box = graph.getBoundingClientRect();
      const pos = (((e.clientX - box.left) * 460) / box.width - 48) / 392;
      show(Math.round(Math.max(0, Math.min(1, pos)) * (series.length - 1)));
    };
    show(
      series.findIndex((r) => r.visits === peak) < 0
        ? 0
        : series.findIndex((r) => r.visits === peak),
    );
    wrap.append(legend, graph, cursor, info);
    return wrap;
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
        timeChart(rows, hours),
        breakdown(hours ? t("الساعة", "Heure") : t("التاريخ", "Date"), rows),
      );
    }
    showTime(data.days.length <= 1);
    const head = el("div", "", "lr-compare");
    const key = el("div", "", "lr-key");
    key.append(el("span", visits), el("span", students));
    const distribution = el("ul", "", "lr-distribution");
    head.append(el("h3", scope));
    groups.append(head, key, distribution);
    const peak = Math.max(1, ...data.groups.map((r) => r.visits));
    for (const row of data.groups) {
      const item = el("li");
      const caption = el("bdi", name(row), "lr-track");
      item.append(caption);
      for (const [label, n] of [
        [visits, row.visits],
        [students, row.students],
      ]) {
        const bar = el("div", "", "lr-series");
        const fill = el("i");
        fill.style.width = (80 * n) / peak + "%";
        bar.setAttribute("aria-label", label + " " + format(n));
        bar.append(fill, el("span", format(n)));
        item.append(bar);
      }
      distribution.append(item);
    }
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
        ? t(
            "ليست لديك صلاحية عرض سجل الدخول.",
            "Accès réservé aux responsables autorisés à consulter les connexions.",
          )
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
