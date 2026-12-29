(() => {
  const box = document.getElementById("official-publications");
  const kind = box.dataset.kind;
  const lang = localStorage.getItem("unem_lang") || document.documentElement.lang;
  const ar = lang !== "fr";
  box.dir = ar ? "rtl" : "ltr";
  const title = document.createElement("h3");
  title.textContent = ar ? "وثائق المعهد الرسمية" : "Documents officiels de l’ISCAE";
  box.append(title);
  const more = document.createElement("button");
  more.type = "button";
  more.textContent = ar ? "عرض المزيد" : "Afficher plus";
  more.style.cssText =
    "min-height:44px;padding:8px 16px;border:0;border-radius:10px;color:#fff;background:#0f5132;cursor:pointer";
  let offset = 0;
  async function load() {
    more.disabled = true;
    try {
      const res = await fetch("/api/public/official?kind=" + kind + "&offset=" + offset);
      if (!res.ok) throw Error("unavailable");
      const docs = await res.json();
      if (!Array.isArray(docs)) throw Error("invalid");
      more.remove();
      for (const d of docs) {
        const url = new URL(d.source_url);
        if (
          url.origin !== "https://www.iscae.mr" ||
          !(
            url.pathname.startsWith("/storage/") || url.pathname.startsWith("/sites/default/files/")
          )
        )
          continue;
        const a = document.createElement("a");
        a.href = url.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.style.cssText =
          "display:flex;gap:10px;align-items:center;justify-content:space-between;min-height:46px;padding:8px 0;border-block-start:1px solid #d3e9df;color:inherit;overflow-wrap:anywhere";
        const label = document.createElement("b");
        label.dir = "auto";
        label.textContent = [
          d.track === "ALL"
            ? ar
              ? "جدول مجمّع"
              : "Planning commun"
            : [d.track, d.level, d.semester].join(" · "),
          d.group_name,
          d.academic_year,
          d.publication_date,
        ]
          .filter(Boolean)
          .join(" · ");
        a.append(label, document.createTextNode("PDF ↗"));
        box.append(a);
        box.hidden = false;
      }
      offset += docs.length;
      if (docs.length === 12) box.append(more);
    } catch {
      if (!offset) box.hidden = true;
      else more.textContent = ar ? "إعادة المحاولة" : "Réessayer";
    } finally {
      more.disabled = false;
    }
  }
  more.addEventListener("click", load);
  load();
})();
