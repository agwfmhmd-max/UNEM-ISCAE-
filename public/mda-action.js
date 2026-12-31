// Share one accessible action across all four signature designs, only on demand.
(() => {
  const sign = document.querySelector(".mda-sign");
  if (!sign) return;
  sign.setAttribute("role", "button");
  sign.tabIndex = 0;
  sign.style.cursor = "pointer";
  let busy = false,
    timer;
  async function open(e) {
    if (!sign.contains(e.target)) return;
    if (e.type === "keydown" && !["Enter", " "].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (busy) return;
    busy = true;
    const label = sign.getAttribute("aria-label") || "MDA — Mohamed Dah Agove";
    sign.setAttribute("aria-busy", "true");
    try {
      const { mode, value } = await fetch("/api/public/footer", {
        signal: AbortSignal.timeout(5000),
      }).then((r) => r.json());
      if (mode === "whatsapp" && /^[1-9][0-9]{7,14}$/.test(value))
        return location.assign("https://wa.me/" + value);
      if (mode === "link" && /^https:\/\//.test(value)) {
        const u = new URL(value);
        if (u.protocol === "https:" && !u.username && !u.password) return location.assign(u.href);
      }
    } catch {
    } finally {
      busy = false;
      sign.removeAttribute("aria-busy");
    }
    const expanded = sign.querySelector(".mda-txt");
    if (expanded && sign.id === "mdaSign") {
      sign.classList.toggle("open");
      sign.setAttribute("aria-expanded", String(sign.classList.contains("open")));
      return;
    }
    let note = document.getElementById("mda-name");
    if (!note) {
      note = document.createElement("span");
      note.id = "mda-name";
      note.dir = "ltr";
      note.setAttribute("role", "status");
      note.style.cssText =
        "position:fixed;bottom:calc(26px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:max-content;max-width:92vw;text-align:center;border-radius:18px;background:#084a36;color:white;box-shadow:0 4px 25px #001b152e;padding:10px 18px;font:600 14px/1.5 system-ui;z-index:2147483646";
      document.body.append(note);
    }
    note.textContent = label;
    clearTimeout(timer);
    timer = setTimeout(() => note.remove(), 4200);
  }
  document.addEventListener("click", open, true);
  document.addEventListener("keydown", open, true);
})();
