(() => {
  "use strict";
  const el = (id) => document.getElementById(id);
  let fr = localStorage.getItem("unem_lang") === "fr";
  const tr = (ar, french) => (fr ? french : ar);
  let student,
    schedules,
    failed = false;
  if (localStorage.getItem("unem_theme") === "dark") document.body.classList.add("night");
  function node(tag, text, className) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = String(text);
    if (className) n.className = className;
    n.dir = "auto";
    return n;
  }
  const norm = (v) =>
    String(v || "")
      .trim()
      .toUpperCase();
  const yearsByLevel = new Map();
  const match = (scope, row) =>
    window.UNEM_GATE.matchesStudyLevel(scope, row.specialization, row.level);
  const levels = () => window.UNEM_GATE.studyLevels(student);
  const levelLabel = (scope) => scope.spec.replace(/^MASTER_/, "Master ") + " · " + scope.level;
  function renderGrades() {
    const list = el("grades");
    list.replaceChildren();
    if (!student.grades?.length) {
      list.append(
        node(
          "p",
          student.grades === null
            ? tr(
                "تعذّر تحميل النتائج الآن. يمكنك إعادة المحاولة أو فتح صفحة النتائج.",
                "Résultats indisponibles. Réessayez ou ouvrez la page des résultats.",
              )
            : tr(
                "لا توجد نتائج منشورة في سجلّك حاليًا. يمكنك البحث في الملفات القديمة من صفحة النتائج.",
                "Aucun résultat publié dans votre dossier. Consultez les anciens fichiers sur la page des résultats.",
              ),
        ),
      );
      return;
    }
    for (const grade of student.grades) {
      const row = node("article", null, "grade");
      const info = node("div");
      const semester =
        grade.semester === "ANNUEL" ? tr("النتيجة السنوية", "Résultat annuel") : grade.semester;
      info.append(
        node("strong", semester),
        node("small", [grade.major, grade.level, grade.academic_year].filter(Boolean).join(" · ")),
      );
      const average = node("div", null, "mark");
      const numeric = Number(grade.moyenne);
      const score =
        grade.moyenne == null || grade.moyenne === ""
          ? "—"
          : Number.isFinite(numeric)
            ? numeric.toLocaleString(fr ? "fr-FR" : "en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            : grade.moyenne;
      average.append(
        node("strong", score),
        node("small", grade.decision || tr("المعدل", "Moyenne")),
      );
      row.append(info, average);
      list.append(row);
    }
  }

  function scheduleCard(item) {
    const card = node("article", null, "schedule-card");
    const link = node(
      "a",
      item.official
        ? tr("فتح الوثيقة الرسمية", "Voir le document officiel")
        : tr("عرض الجدول", "Voir le planning"),
    );
    link.href = item.official || "/emplois?open=" + encodeURIComponent(item.id);
    if (item.official) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    card.append(
      node("strong", item.title || tr("جدول الحصص", "Emploi du temps")),
      node(
        "small",
        [item.specialization, item.level, item.group_name, item.semester, item.academic_year]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    if (Array.isArray(item.rows) && item.rows.length) {
      const days = new Map();
      for (const row of item.rows) {
        if (!row || !(row.day || row.subject || row.time)) continue;
        if (!days.has(row.day)) days.set(row.day, []);
        days.get(row.day).push(row);
      }
      for (const [day, rows] of days) {
        const section = node("details");
        section.open = card.querySelector("details") === null && !item.official;
        section.append(node("summary", day || tr("الحصص", "Cours")));
        for (const r of rows) {
          const lesson = node("div", null, "lesson");
          lesson.append(
            node("b", r.time),
            node("span", [r.subject, r.room, r.teacher].filter(Boolean).join(" · ")),
          );
          section.append(lesson);
        }
        card.append(section);
      }
    }
    card.append(link);
    return card;
  }
  function renderSchedules() {
    const list = el("timetables");
    const filters = el("year").closest(".filters");
    const all = levels();
    list.replaceChildren();
    filters.hidden = all.length !== 1;
    if (!all.length) {
      list.append(
        node(
          "p",
          tr("لا يوجد مستوى دراسي مسجّل حاليًا.", "Aucun niveau d’études enregistré actuellement."),
        ),
      );
      return;
    }
    if (!schedules) {
      list.append(node("p", tr("جارٍ تحميل الجداول…", "Chargement des emplois du temps…")));
      return;
    }
    if (all.length === 1) {
      renderLevel(all[0], list, el("year"), el("group"));
      return;
    }
    for (const [index, scope] of all.entries()) {
      const section = node("section", null, "study-level");
      section.dir = fr ? "ltr" : "rtl";
      const header = node("h3", levelLabel(scope));
      const options = filters.cloneNode(true);
      options.hidden = false;
      const [year, group] = options.querySelectorAll("select");
      options.querySelectorAll("[id]").forEach((n) => (n.id += "-" + index));
      const items = node("div");
      items.dir = section.dir;
      section.append(header, options, items);
      list.append(section);
      renderLevel(scope, items, year, group);
    }
  }
  function renderLevel(scope, list, year, group) {
    const rows = schedules.filter((x) => match(scope, x));
    const keyBase = ["unem_group", student.reg, scope.spec, scope.level].join("|");
    const years = [...new Set(rows.map((x) => x.academic_year))].sort().reverse();
    year.onchange = () => {
      yearsByLevel.set(keyBase, year.value);
      list.replaceChildren();
      renderLevel(scope, list, year, group);
    };

    const activeYear = years.includes(yearsByLevel.get(keyBase))
      ? yearsByLevel.get(keyBase)
      : years[0];
    year.parentNode.hidden = years.length < 2;
    year.replaceChildren(...years.map((y) => new Option(y, y)));
    if (activeYear) year.value = activeYear;
    const entries = rows.filter((x) => x.academic_year === activeYear);
    const groups = [...new Set(entries.map((x) => norm(x.group_name)).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b, "fr", { numeric: true }),
    );
    const key = keyBase + "|" + activeYear;
    const preferred = localStorage.getItem(key);
    group.parentNode.hidden = groups.length < 2;
    group.replaceChildren(
      new Option(tr("اختر مجموعتك", "Choisir mon groupe"), ""),
      ...groups.map((g) => new Option(g, g)),
    );
    group.value = groups.includes(preferred) ? preferred : groups.length === 1 ? groups[0] : "";
    group.onchange = () => {
      localStorage.setItem(key, group.value);
      list.replaceChildren();
      renderLevel(scope, list, year, group);
    };
    if (groups.length > 1 && !group.value)
      list.append(
        node(
          "p",
          tr(
            "اختر مجموعتك لعرض حصصها وحفظ الاختيار على هذا الجهاز.",
            "Choisissez votre groupe pour afficher ses cours et mémoriser votre choix sur cet appareil.",
          ),
        ),
      );
    if (!entries.length)
      list.append(
        node(
          "p",
          failed
            ? tr(
                "تعذّر تحميل الجدول الآن. أعد المحاولة أو افتح صفحة الجداول.",
                "Chargement impossible. Réessayez ou consultez les emplois du temps.",
              )
            : tr(
                "لا يوجد جدول منشور لتخصصك ومستواك حاليًا.",
                "Aucun emploi du temps publié pour votre filière et votre niveau.",
              ),
        ),
      );
    for (const item of entries)
      if (!norm(item.group_name) || norm(item.group_name) === group.value)
        list.append(scheduleCard(item));
  }
  async function read(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(8500) });
    if (!res.ok) throw Error("unavailable");
    const data = await res.json();
    if (!Array.isArray(data)) throw Error("invalid");
    return data;
  }
  // Fallback for an ISCAE PDF covering several programmes.
  function officialPages(docs, scope) {
    for (const doc of docs) {
      if (
        doc.kind !== "schedules" ||
        !Array.isArray(doc.page_index) ||
        !/^https:\/\/www\.iscae\.mr\/(storage\/avis|sites\/default\/files)\/[^?#]+\.pdf$/i.test(
          doc.source_url,
        )
      )
        continue;
      const pages = doc.page_index.filter(
        (x) =>
          x &&
          window.UNEM_GATE.matchesStudyLevel(scope, x.track, x.level) &&
          Number.isInteger(x.page) &&
          x.page > 0 &&
          x.page <= 250,
      );
      if (pages.length)
        return pages.map((x) => ({
          ...x,
          specialization: x.track,
          academic_year: doc.academic_year,
          official: doc.source_url + "#page=" + x.page,
        }));
    }
    return [];
  }
  let repaintPhoto;
  function render() {
    document.documentElement.lang = fr ? "fr" : "ar";
    document.documentElement.dir = fr ? "ltr" : "rtl";
    const title = tr("فضائي الدراسي", "Mon espace étudiant");
    document.title = title + " | UNEM ISCAE";
    const headings = {
      title,
      home: tr("الرئيسية", "Accueil"),
      logout: tr("تسجيل الخروج", "Déconnexion"),
      language: fr ? "العربية" : "FR",
      retry: tr("إعادة المحاولة", "Réessayer"),
      "year-label": tr("السنة الجامعية", "Année universitaire"),
      "group-label": tr("المجموعة", "Groupe"),
      "results-heading": tr("نتائجي", "Mes résultats"),
      "schedule-heading": tr("جدولي الدراسي", "Mon emploi du temps"),
      details: tr("النتائج والتفاصيل", "Résultats et détails"),
      all: tr("كل الجداول", "Tous les emplois du temps"),
    };
    headings["results-tab"] = headings["results-heading"];
    if (levels().length > 1)
      headings["schedule-heading"] = tr("جداولي الدراسية", "Mes emplois du temps");
    headings["schedule-tab"] = headings["schedule-heading"];
    for (const [id, text] of Object.entries(headings)) el(id).textContent = text;
    el("retry").hidden = !failed && student?.grades !== null;
    el("status").hidden = !!student;
    el("status").textContent = failed
      ? tr(
          "تعذّر التحقق من الجلسة. تأكد من الاتصال وأعد المحاولة.",
          "Vérification de la session impossible. Vérifiez votre connexion.",
        )
      : tr("جارٍ التحقق من حسابك…", "Vérification de votre compte…");
    if (!student) return;
    repaintPhoto?.();
    el("dashboard").hidden = false;
    el("name").textContent = student.name;
    el("scope").textContent = [student.reg, ...levels().map(levelLabel)]
      .filter(Boolean)
      .join("   ·   ");
    renderGrades();
    renderSchedules();
  }
  el("logout").onclick = () => {
    el("logout").disabled = true;
    window.UNEM_GATE.logout();
  };
  el("retry").onclick = () => location.reload();
  el("language").onclick = () => {
    fr = !fr;
    localStorage.setItem("unem_lang", fr ? "fr" : "ar");
    render();
  };
  function clear() {
    yearsByLevel.clear();
    student = null;
    schedules = null;
    el("dashboard").hidden = true;
    for (const id of ["name", "scope", "grades", "timetables", "group", "year"])
      el(id).replaceChildren();
  }
  window.addEventListener("unem:student", (e) => {
    if (!e.detail) clear();
  });
  window.addEventListener("pagehide", clear);
  render();
  (async () => {
    const gate = window.UNEM_GATE;
    if (!gate?.student()) {
      location.replace("/login");
      return;
    }
    const pending = read("/api/public/schedules").catch(() => null);
    student = await gate.ready;
    if (!student) {
      failed = true;
      render();
      return;
    }
    render();
    const verified = student;
    import("/student-photo.js?v=2027")
      .then(({ mount }) => {
        if (student === verified) repaintPhoto = mount(verified, tr);
      })
      .catch(() => {
        /* Optional photo module. Keep schedules and results available offline. */
      });
    const rows = await pending;
    if (!student) return;
    failed = !rows;
    const scopes = levels();
    schedules = (rows || []).filter(
      (x) => x.is_active === true && scopes.some((scope) => match(scope, x)),
    );
    const missing = scopes.filter((scope) => !schedules.some((x) => match(scope, x)));
    if (missing.length) {
      try {
        const docs = await read("/api/public/official?kind=schedules&offset=0");
        if (!student) return;
        for (const scope of missing) schedules.push(...officialPages(docs, scope));
        if (scopes.every((scope) => schedules.some((x) => match(scope, x)))) failed = false;
      } catch {
        /* optional source */
      }
    }
    if (!student) return;
    render();
    if (["#schedule", "#results"].includes(location.hash))
      el(location.hash.slice(1)).scrollIntoView();
  })();
})();
