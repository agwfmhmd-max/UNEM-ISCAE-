// Loaded only on demand from the primary administrator's student screen.
import { el, button } from "/voice-common.js?v=2027-1";

export async function open(client, id, saved, specs) {
  if (document.querySelector("#st-owner")) return;
  const dialog = el("dialog");
  dialog.id = "st-owner";
  dialog.dir = "rtl";
  dialog.setAttribute("aria-labelledby", "st-owner-title");
  const css = el("style");
  css.textContent = `
    #st-owner{width:min(470px,94vw);max-height:90dvh;box-sizing:border-box;margin:auto;border:0;border-radius:20px;padding:20px;background:#fff;color:#183c31;font:inherit;box-shadow:0 18px 65px #001e173d;overflow:auto}
    #st-owner::backdrop{background:#001d1799}
    #st-owner :is(header,footer,.st-pair){display:flex;align-items:center;justify-content:space-between;gap:10px}
    #st-owner :is(footer,.st-pair){flex-wrap:wrap}
    #st-owner h2{font-size:1.2rem;color:inherit;margin:0}
    #st-owner form{display:grid;gap:12px;margin:12px 0}
    #st-owner label{display:grid;gap:5px;min-width:0;flex:1;font-weight:700}
    #st-owner :is(input:not([type=checkbox]),select){width:100%;border:1px solid #b9d4ca;min-width:0;color:inherit;background:transparent;border-radius:10px;padding:10px;font:inherit;box-sizing:border-box}
    #st-owner button{font:inherit;font-weight:700;cursor:pointer;border:0;border-radius:10px;padding:9px 13px;background:#e5f4ef;color:#075137}
    #st-owner button:disabled{opacity:.6;cursor:wait}
    #st-owner button[type=submit]{background:#086344;color:white}
    #st-owner button.danger{background:#ffeaea;color:#9b2020}
    #st-owner .check{display:flex;align-items:center;gap:8px;cursor:pointer}
    #st-owner input[type=checkbox]{accent-color:#086344;width:18px;height:18px;margin:0}
    #st-owner [hidden],#st-owner p:empty{display:none!important}
    #st-owner p{font-weight:700;margin:10px 0;font-size:0.94rem}
    #st-owner [role=alert]{color:#bd3333}
    :is(.night,.dark-mode) #st-owner{background:#142e26;color:#f4faf7;color-scheme:dark}
    :is(.night,.dark-mode) #st-owner option{background:#142e26}
  `;
  const header = el("header"),
    title = el("h2", id ? "إدارة الطالب" : "إضافة طالب");
  title.id = "st-owner-title";
  const close = button("×", () => dialog.close());
  close.setAttribute("aria-label", "إغلاق");
  header.append(title, close);
  const notice = el("p", "جارٍ التحميل…");
  notice.setAttribute("role", "status");
  const error = el("p");
  error.setAttribute("role", "alert");
  dialog.append(css, header, notice, error);
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  async function rpc(action, args) {
    const { data, error } = await client.rpc("student_owner", { p_action: action, p_args: args });
    if (error || !data) throw error || Error();
    return data;
  }
  const errors = {
    duplicate_registration: id ? "رقم التسجيل مرتبط بطالب آخر." : "الطالب مسجّل في هذا المستوى بالفعل.",
    scope_conflict: "التخصص مختلف للمستوى نفسه. راجع معلومات الطالب من صفحة التعديل.",
    account_unavailable: "راجع حالة الحساب قبل إضافة مستوى. الإضافة لا تغيّر حالة الاعتماد أو الحظر.",
    roster_conflict: "بيانات الطالب لا تطابق اللائحة الرسمية.",
    bad_identity: "تحقق من الاسم ورقم التسجيل.",
    bad_scope: "اختر مستويين مختلفين ومتوافقين مع التخصص.",
    stale_record: "تغيّرت بيانات الطالب. أعد فتح الحساب للاطلاع على آخر تعديل.",
    multiple_enrollments: "توجد تسجيلات إضافية في اللوائح. راجعها قبل تغيير المستويات.",
    forbidden: "هذه العملية متاحة للمشرف الرئيسي فقط.",
  };
  const report = (e) => {
    notice.textContent = "";
    error.textContent = errors[e?.message] || "تعذّر تنفيذ الطلب. أعد المحاولة.";
  };
  let original;
  try {
    if (id) original = await rpc("get", { id });
  } catch (e) {
    report(e);
    return;
  }
  if (!dialog.open) return;
  notice.textContent = original?.blocked ? "هذا الحساب محظور." : "";
  if (!id) notice.textContent = "لإضافة مستوى إلى طالب معتمد، أدخل اسمه ورقم تسجيله واختر المستوى الجديد. سيبقى حسابه ومستواه السابق محفوظين.";
  const form = el("form");
  const label = (text, field) => {
    const l = el("label", text);
    l.append(field);
    return l;
  };
  const name = el("input"),
    reg = el("input");
  name.name = "studentName";
  name.value = original?.name || "";
  name.minLength = 3;
  name.maxLength = 80;
  name.dir = "auto";
  reg.name = "registration";
  reg.dir = "ltr";
  reg.placeholder = "I12345";
  reg.value = original?.reg || "";
  reg.pattern = "[iI][1-9][0-9]{4}";
  reg.maxLength = 6;
  name.required = reg.required = true;
  form.append(label("الاسم الكامل", name), label("رقم التسجيل", reg));
  function scope(value, secondary) {
    const group = el("div", null, "st-pair");
    const spec = el("select"),
      level = el("select");
    for (const [key, text] of specs) spec.add(new Option(text, key));
    spec.value = value?.spec || specs[0][0];
    function levels() {
      const previous = level.value || value?.level;
      const options = ["DI", "RT"].includes(spec.value) ? ["L2", "L3"]
        : spec.value.startsWith("MASTER_") ? ["M1", "M2"] : ["L1", "L2", "L3"];
      level.replaceChildren(...options.map((v) => new Option(v, v)));
      if (options.includes(previous)) level.value = previous;
    }
    levels();
    spec.onchange = levels;
    group.append(
      label(secondary ? "التخصص الثاني" : "التخصص", spec),
      label(secondary ? "المستوى الثاني" : "المستوى", level),
    );
    return { group, spec, level, read: () => ({ spec: spec.value, level: level.value }) };
  }
  const first = scope(original),
    second = scope(original?.extra?.[0], true);
  const dual = el("input");
  dual.type = "checkbox";
  dual.checked = !!original?.extra?.length;
  const toggle = label("تسجيل الطالب في مستوى ثانٍ", dual);
  toggle.className = "check";
  toggle.prepend(dual);
  second.group.hidden = !dual.checked;
  dual.onchange = () => {
    second.group.hidden = !dual.checked;
    if (dual.checked && !original?.extra?.length) {
      second.spec.value = first.spec.value;
      second.spec.onchange();
      if (second.level.value === first.level.value) {
        second.level.value = [...second.level.options].find(o => o.value !== first.level.value).value;
      }
    }
  };
  if (original?.promo) form.append(el("p", "خريج · الدفعة " + original.promo));
  else form.append(first.group, toggle, second.group);
  const save = el("button", id ? "حفظ التعديلات" : "إضافة واعتماد الطالب");
  save.type = "submit";
  form.append(save);
  dialog.insertBefore(form, error);
  const actions = el("footer");
  dialog.append(actions);
  let busy = false;
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  async function commit(action, args, prompt) {
    if (busy || (prompt && !confirm(prompt))) return;
    busy = true;
    error.textContent = "";
    for (const field of dialog.querySelectorAll("button,input,select")) field.disabled = true;
    try {
      const result = await rpc(action, args);
      if (!result.ok) throw Error();
      dialog.close();
      saved(result);
    } catch (e) {
      report(e);
      busy = false;
      for (const field of dialog.querySelectorAll("button,input,select")) field.disabled = false;
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const secondary = dual.checked ? second.read() : null;
    if (secondary && secondary.level === first.level.value) return report(Error("bad_scope"));
    const registration = reg.value.toUpperCase();
    commit(
      id ? "update" : "create",
      {
        id,
        original,
        name: name.value.trim(),
        reg: registration,
        secondary,
        ...(original?.promo ? { spec: original.spec, level: original.level } : first.read()),
      },
      id && registration !== original.reg.toUpperCase()
        ? "سيؤدي تغيير رقم التسجيل إلى إنهاء جلسات الطالب. هل تريد المتابعة؟"
        : "",
    );
  };
  if (id) {
    const { blocked, voice_hidden: hidden } = original;
    actions.append(
      button(
        blocked ? "فك حظر الحساب" : "حظر الحساب",
        () =>
          commit(
            blocked ? "unblock" : "block",
            { id },
            blocked
              ? "إعادة الحساب إلى حالته السابقة؟"
              : "حظر هذا الحساب وإنهاء جلساته على جميع الأجهزة؟",
          ),
        blocked ? "restore" : "danger",
      ),
      button(
        hidden ? "إظهار صوت الطالب" : "إخفاء صوت الطالب",
        () =>
          commit(
            hidden ? "show_voice" : "hide_voice",
            { id },
            hidden
              ? "إعادة إتاحة صوت الطالب ورسائله؟"
              : "إخفاء صوت الطالب عنه وإخفاء رسائله عن بقية المشرفين؟",
          ),
        "visibility",
      ),
    );
  }
  if (!id) name.focus();
}
