// The existing gate emits the conflict button after the server rejects a sign-in.
(() => {
  let conflict = "";
  const clean = (value) =>
    String(value || "")
      .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ")
      .trim();
  function update() {
    const box = document.querySelector("#ug-err");
    if (!box || box.querySelector("#ug-help")) return;
    if (box.querySelector("#ug-report")) conflict = box.firstChild?.textContent;
    else if (!conflict || box.textContent !== conflict) return;
    const fr = localStorage.getItem("unem_lang") === "fr";
    const name = clean(window.__unemGateName);
    const reg = clean(window.__unemGateReg);
    const draft = fr
      ? [
          "Bonjour, assistance UNEM ISCAE",
          "Objet : connexion depuis un autre appareil",
          "Nom complet : " + name,
          "Matricule : " + reg,
          "Je ne reconnais pas cette session. Pouvez-vous vérifier mon compte et m’aider à me connecter ?",
        ]
      : [
          "السلام عليكم، مشرف منصة UNEM ISCAE",
          "الموضوع: تسجيل دخول من جهاز آخر",
          "الاسم الكامل: " + name,
          "رقم التسجيل: " + reg,
          "ظهرت لي جلسة لا أعرفها. أرجو التحقق من حسابي ومساعدتي على تسجيل الدخول. شكرًا لكم.",
        ];
    const link = document.createElement("a");
    link.id = "ug-help";
    link.href = "https://wa.me/22220479962?text=" + encodeURIComponent(draft.join("\n"));
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.cssText =
      "display:block;width:fit-content;margin:10px auto 0;padding:9px 14px;background:#096343;color:white;border-radius:12px;text-decoration:none;font-weight:700";
    link.textContent = "WhatsApp  +22220479962";
    link.dir = "ltr";
    box.replaceChildren(
      fr
        ? "Ce compte est connecté sur un autre appareil. Si ce n’est pas vous, contactez l’administrateur."
        : "هذا الحساب مسجّل دخوله من جهاز آخر. إذا لم تكن أنت، تواصل مع المشرف.",
      link,
    );
  }
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  update();
})();
