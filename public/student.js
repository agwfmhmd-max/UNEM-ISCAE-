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
  function matches(track, level) {
    if (!norm(student.spec) || !norm(student.level) || norm(level) !== norm(student.level))
      return false;
    const alias = (v) =>
      /^M[12]$/.test(norm(level)) ? norm(v).replace(/^MASTER[ _-]/, "") : norm(v);
    return alias(track) === alias(student.spec);
  }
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
    const list = el("timetables"),
      year = el("year"),
      group = el("group");
    list.replaceChildren();
    if (!schedules) {
      list.append(node("p", tr("جارٍ تحميل الجداول…", "Chargement des emplois du temps…")));
      return;
    }
    const years = [...new Set(schedules.map((x) => x.academic_year))].sort().reverse();
    const activeYear = years.includes(year.value) ? year.value : years[0];
    year.parentNode.hidden = years.length < 2;
    year.replaceChildren(...years.map((y) => new Option(y, y)));
    if (activeYear) year.value = activeYear;
    const entries = schedules.filter((x) => x.academic_year === activeYear);
    const groups = [...new Set(entries.map((x) => norm(x.group_name)).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b, "fr", { numeric: true }),
    );
    const key = ["unem_group", student.reg, student.spec, student.level, activeYear].join("|");
    const preferred = localStorage.getItem(key);
    group.parentNode.hidden = groups.length < 2;
    group.replaceChildren(
      new Option(tr("اختر مجموعتك", "Choisir mon groupe"), ""),
      ...groups.map((g) => new Option(g, g)),
    );
    group.value = groups.includes(preferred) ? preferred : groups.length === 1 ? groups[0] : "";
    group.onchange = () => {
      localStorage.setItem(key, group.value);
      renderSchedules();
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
  async function officialPages() {
    const docs = await read("/api/public/official?kind=schedules&offset=0");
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
          x && matches(x.track, x.level) && Number.isInteger(x.page) && x.page > 0 && x.page <= 250,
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
    el("dashboard").hidden = false;
    el("name").textContent = student.name;
    el("scope").textContent = [student.reg, student.spec, student.level]
      .filter(Boolean)
      .join("   ·   ");
    renderGrades();
    renderSchedules();
  }
  el("year").onchange = renderSchedules;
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
    const rows = await pending;
    if (!student) return;
    failed = !rows;
    schedules = (rows || []).filter(
      (x) => x.is_active === true && matches(x.specialization, x.level),
    );
    if (!schedules.length) {
      try {
        schedules = await officialPages();
        if (schedules.length) failed = false;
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
