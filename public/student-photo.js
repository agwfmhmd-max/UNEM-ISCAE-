// Bind the preview and writes to this verified session only.
export function mount(student, tr) {
  const el = (id) => document.getElementById(id);
  const panel = el("photo-panel"),
    button = el("photo-pick"),
    file = el("photo-file"),
    img = el("photo"),
    name = el("photo-label"),
    remove = el("photo-delete"),
    notice = el("photo-notice");
  const session = localStorage.getItem("unem_student_session_id"),
    token = localStorage.getItem("unem_community_token");
  let active = true,
    busy = false,
    revision = 0,
    photo = "";
  function current() {
    return (
      active &&
      session === localStorage.getItem("unem_student_session_id") &&
      token === localStorage.getItem("unem_community_token")
    );
  }
  function reset() {
    active = false;
    photo = "";
    img.removeAttribute("src");
    panel.hidden = true;
    notice.textContent = "";
    file.value = "";
  }
  window.addEventListener("pagehide", reset, { once: true });
  window.addEventListener("unem:student", (e) => {
    if (!e.detail || e.detail.reg !== student.reg) reset();
  });
  window.addEventListener("storage", () => {
    if (!current()) reset();
  });
  function paint() {
    if (!current()) return reset();
    img.hidden = !photo;
    remove.hidden = !photo;
    if (photo) img.src = photo;
    else img.removeAttribute("src");
    name.textContent = photo
      ? tr("تغيير الصورة", "Modifier la photo")
      : tr("إضافة صورة", "Ajouter une photo");
    remove.textContent = tr("حذف", "Supprimer");
    button.disabled = remove.disabled = busy;
    panel.hidden = false;
  }
  async function sync(image, id) {
    const res = await fetch("/api/student-photo", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session, token, image }),
    });
    if (!res.ok) throw Error();
    const data = await res.json();
    if (!current() || id !== revision) return;
    if (
      data.reg !== student.reg ||
      (data.avatar_data &&
        !/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(data.avatar_data))
    )
      throw Error();
    photo = data.avatar_data || "";
    try {
      if (photo)
        localStorage.setItem(
          "unem_student_avatar",
          JSON.stringify({ reg: student.reg, data: photo }),
        );
      else localStorage.removeItem("unem_student_avatar");
    } catch {}
    paint();
  }
  async function edit(input) {
    if (!current() || busy) return;
    busy = true;
    const id = ++revision;
    notice.textContent = tr("جارٍ الحفظ…", "Enregistrement…");
    paint();
    try {
      let data = "";
      if (input) {
        if (
          input.size > 8 * 1024 * 1024 ||
          !["image/jpeg", "image/png", "image/webp"].includes(input.type)
        ) {
          notice.textContent = tr(
            "اختر صورة JPG أو PNG أو WebP بحجم لا يتجاوز 8 م.ب.",
            "JPG, PNG ou WebP, 8 Mo maximum.",
          );
          return;
        }
        const bitmap = await createImageBitmap(input);
        const size = Math.min(bitmap.width, bitmap.height);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 224;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 224, 224);
        ctx.drawImage(
          bitmap,
          (bitmap.width - size) / 2,
          (bitmap.height - size) / 2,
          size,
          size,
          0,
          0,
          224,
          224,
        );
        bitmap.close();
        data = canvas.toDataURL("image/jpeg", 0.84);
      }
      if (!current()) return reset();
      await sync(data, id);
      if (current())
        notice.textContent = input
          ? tr("حُفظت الصورة", "Photo enregistrée")
          : tr("حُذفت الصورة", "Photo supprimée");
    } catch {
      if (current())
        notice.textContent = tr(
          "تعذّر حفظ الصورة. أعد المحاولة.",
          "Échec de l’enregistrement. Réessayez.",
        );
    } finally {
      busy = false;
      paint();
    }
  }
  button.onclick = () => file.click();
  file.onchange = () => {
    const f = file.files[0];
    file.value = "";
    if (f) edit(f);
  };
  remove.onclick = () => {
    if (confirm(tr("حذف صورتك الشخصية؟", "Supprimer votre photo ?"))) edit(null);
  };
  paint();
  sync(undefined, 0).catch(() => {
    if (current() && !revision)
      notice.textContent = tr("تعذّر تحميل الصورة.", "Photo indisponible.");
  });
  return paint;
}
