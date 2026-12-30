// Official PDFs only. Never extract grades or request the institute's pages from a student session.
(() => {
  const box = document.getElementById("official-publications");
  if (!box) return;
  const kind = box.dataset.kind;
  const schedule = kind === "schedules";
  if (!schedule) {
    const fr = langFromStorage() === "fr";
    const find = (selector) => document.querySelector(selector);
    const search = find(".search-box");
    if (search) {
      search.dir = fr ? "ltr" : "rtl";
      search.lang = fr ? "fr" : "ar";
      if (fr) {
        find(".search-box h3").textContent = "Mes résultats";
        find(".search-box p").textContent =
          "Saisissez votre matricule pour consulter les semestres disponibles.";
        find("#matricule").placeholder = "Matricule (ex. I21567)";
        const button = find("#searchForm .btn-search");
        button.replaceChildren(button.querySelector("i"), " Consulter mes résultats");
        const home = find("#main-header .btn-home");
        home.replaceChildren(home.querySelector("i"), " Accueil");
        find("#hub-open-btn b").textContent = "Excellence ISCAE";
        find("#hub-open-btn small").textContent = "Lauréats et classements";
      }
    }
  }
  let documents = [],
    offset = 0,
    moreAllowed = false,
    waiting = false,
    failed = false;
  function langFromStorage() {
    try {
      return localStorage.getItem("unem_lang") || (schedule ? document.documentElement.lang : "ar");
    } catch {
      return "ar";
    }
  }
  const lang = langFromStorage;
  const tr = (ar, fr) => (lang() === "fr" ? fr : ar);
  function element(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  }
  function source(doc) {
    try {
      const u = new URL(doc.source_url);
      if (
        u.origin !== "https://www.iscae.mr" ||
        u.username ||
        u.password ||
        u.search ||
        u.hash ||
        !/^\/(storage\/(avis|resultats)|sites\/default\/files)\/.+\.pdf$/i.test(u.pathname)
      )
        return null;
      return u.href;
    } catch {
      return null;
    }
  }
  function linkTo(url, caption, cls) {
    const a = element("a", cls, caption);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function labelDate(doc) {
    const raw = doc.effective_date;
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return new Intl.DateTimeFormat(tr("ar-MR-u-nu-latn", "fr-FR"), {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(new Date(raw + "T12:00:00Z"));
    }
    return doc.publication_date || "";
  }
  function draw() {
    box.dir = tr("rtl", "ltr");
    box.lang = tr("ar", "fr");
    box.replaceChildren();
    if (!documents.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const header = element("div", "of-head");
    header.append(
      element(
        "h3",
        "",
        schedule
          ? tr("جداول المعهد الرسمية", "Horaires officiels de l’ISCAE")
          : tr("وثائق النتائج الرسمية", "Résultats officiels de l’ISCAE"),
      ),
    );
    header.append(
      linkTo(
        "https://www.iscae.mr/" + (schedule ? "avis" : "resultats"),
        tr("المصدر", "Source") + " ↗",
        "of-origin",
      ),
    );
    box.append(header);
    const choose = element("select", "of-picker");
    choose.setAttribute(
      "aria-label",
      schedule
        ? tr("اختر إصدار الجدول", "Version de l’emploi du temps")
        : tr("اختر وثيقة النتائج", "Choisir les résultats"),
    );
    const controls = element("div", "of-controls");
    const target = element("div", "of-target");
    const previous = box.dataset.selected;
    documents.forEach((doc, i) => {
      const title =
        doc.track === "ALL"
          ? tr("جدول مجمّع", "Planning commun")
          : [doc.track, doc.level, doc.semester, doc.group_name].filter(Boolean).join(" · ");
      const option = new Option(
        [labelDate(doc), title, doc.academic_year ? "\u2066" + doc.academic_year + "\u2069" : ""]
          .filter(Boolean)
          .join("   —   "),
        String(i),
      );
      option.dir = "auto";
      choose.add(option);
    });
    if (previous && documents[Number(previous)]) choose.value = previous;
    choose.addEventListener("change", () => {
      delete box.dataset.page;
      renderDocument();
    });
    function renderDocument() {
      const d = documents[Number(choose.value)];
      box.dataset.selected = choose.value;
      const url = source(d);
      const entries = (Array.isArray(d.page_index) ? d.page_index : []).filter(
        (r) => r && Number.isInteger(r.page) && r.page > 0 && r.page <= 250,
      );
      target.replaceChildren();
      if (schedule && entries.length) {
        const picker = element("select", "of-profile");
        picker.setAttribute(
          "aria-label",
          tr("اختر التخصص والمستوى والمجموعة", "Filière, niveau et groupe"),
        );
        picker.add(new Option(tr("كل التخصصات والمجموعات", "Toutes les filières et groupes"), ""));
        for (const row of entries) {
          const profile = [row.track, row.level, row.semester, row.group_name]
            .filter(Boolean)
            .join(" • ");
          const opt = new Option(
            "\u2066" + profile + "\u2069  —  " + tr("ص. ", "p. ") + row.page,
            String(row.page),
          );
          opt.dir = "ltr";
          picker.add(opt);
        }
        const open = linkTo(url, "", "of-open");
        function selectPage() {
          const n = picker.value;
          box.dataset.page = n;
          open.textContent =
            (n
              ? tr("فتح الصفحة ", "Ouvrir la page ") + n
              : tr("فتح الجدول كاملاً", "Planning complet")) + " ↗";
          open.href = url + (n ? "#page=" + n : "");
        }
        if (box.dataset.page && entries.some((r) => String(r.page) === box.dataset.page))
          picker.value = box.dataset.page;
        picker.onchange = selectPage;
        selectPage();
        target.append(picker, open);
      } else target.append(linkTo(url, tr("فتح الوثيقة", "Ouvrir le PDF") + " ↗", "of-open"));
    }
    controls.append(choose, target);
    box.append(controls);
    renderDocument();
    if (moreAllowed || failed) {
      const more = element(
        "button",
        "of-more",
        failed ? tr("إعادة المحاولة", "Réessayer") : tr("عرض المزيد", "Afficher plus"),
      );
      more.type = "button";
      more.disabled = waiting;
      more.onclick = () => load(false);
      box.append(more);
    }
  }
  async function load(reset) {
    if (waiting || (reset && offset > 12)) return;
    waiting = true;
    const abort = new AbortController(),
      timeout = setTimeout(() => abort.abort(), 10000);
    try {
      const res = await fetch(
        "/api/public/official?kind=" + kind + "&offset=" + (reset ? 0 : offset),
        { signal: abort.signal },
      );
      if (!res.ok) throw Error("unavailable");
      const batch = await res.json();
      if (!Array.isArray(batch)) throw Error("invalid");
      const next = batch.filter((doc) => doc && doc.kind === kind && source(doc));
      const joined = reset ? next : documents.concat(next);
      const changed = JSON.stringify(joined) !== JSON.stringify(documents);
      documents = joined;
      offset = (reset ? 0 : offset) + batch.length;
      moreAllowed = batch.length === 12;
      const refresh = failed || !reset || changed;
      failed = false;
      if (refresh) draw();
    } catch {
      if (!reset) {
        failed = true;
        draw();
      }
    } finally {
      clearTimeout(timeout);
      waiting = false;
      const more = box.querySelector(".of-more");
      if (more) more.disabled = false;
    }
  }
  new MutationObserver(draw).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["lang"],
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "unem_lang") draw();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) load(true);
  });
  const interval = setInterval(() => {
    if (document.visibilityState === "visible" && !box.contains(document.activeElement)) load(true);
  }, 300000);
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) clearInterval(interval);
  });
  load(true);
})();
