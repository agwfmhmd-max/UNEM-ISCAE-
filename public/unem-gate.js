/* =====================================================================
 * UNEM ISCAE — بوابة دخول الطلاب (الاسم الكامل + رقم التسجيل)
 *  - تظهر عند فتح المنصة إذا لم يكن الطالب مسجّلاً على هذا الجهاز.
 *  - التحقق في قاعدة البيانات (دالة student_gate): الحساب المعروف يدخل مباشرة،
 *    وإن لم يوجد رقم التسجيل يُسمح بإنشاء حساب طالب مع اختيار التخصص والمستوى.
 *  - يُحفظ الحساب على الجهاز وفي قاعدة البيانات، فلا تُطلب المعلومات مرة أخرى.
 *  - الرمز السري للجهاز هو نفسه المستخدم في المجتمع: unem_community_token
 *  Developer: MDA — Mohamed Dah Agove
 * ===================================================================== */
(function () {
  "use strict";
  if (window.__unemGate) return;
  window.__unemGate = true;

  var SB_URL = "https://cbaswqaufawdsvadizyi.supabase.co";
  var SB_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNiYXN3cWF1ZmF3ZHN2YWRpenlpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc4Mzg1MTQsImV4cCI6MjA5MzQxNDUxNH0.tv-u05JTkUFFkdYgR4gUyRb0TZKtDEwEwRQLRQSljHU";
  var K_TOKEN = "unem_community_token",
    K_STUDENT = "unem_student",
    K_STAFF = "unem_gate_staff",
    K_LANG = "unem_lang";
  var IS_APP = location.pathname === "/" || location.pathname === "/index.html";
  var IS_COMMUNITY =
    /^\/community\/?$/.test(location.pathname) || /\/community\.html$/.test(location.pathname);

  var IS_LOGIN = /^\/login\/?$/.test(location.pathname);
  var IS_SPACE = /^\/student\/?$/.test(location.pathname);
  var K_GUEST = "unem_guest";
  function tab(key, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(key);
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch (_) {}
    return null;
  }
  function rememberPage() {
    tab("unem_return", location.pathname + location.search + location.hash);
  }
  function enter(guest) {
    leaving = true;
    clearInterval(pollTimer);
    clearInterval(reportTimer);
    var next = tab("unem_return") || "/";
    tab("unem_return", null);
    tab("unem_welcome_seen", "1");
    // Keep notification links inside the platform. Never accept arbitrary redirects.
    var target = new URL("/", location.origin);
    try {
      var url = new URL(next, location.origin);
      if (url.origin === location.origin && /^\/(resultats|emplois|moyenne|community|membership|student)?\/?$/.test(url.pathname)
          && !(guest && /^\/(community|student|membership)/.test(url.pathname))) target = url;
    } catch (_) {}
    location.replace(target.href);
  }

  function ls(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  }
  function uuid() {
    try {
      if (crypto.randomUUID) return crypto.randomUUID();
    } catch (e) {}
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    return Array.from(bytes, function (b, i) {
      return ([4,6,8,10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0");
    }).join("");
  }
  function token() {
    var t = ls(K_TOKEN);
    if (!t || t.length < 30) {
      t = uuid() + uuid();
      ls(K_TOKEN, t);
    }
    return t;
  }
  function lang() {
    return ls(K_LANG) === "fr" ? "fr" : "ar";
  }

  var T = {
    ar: {
      guest: "المتابعة كضيف",
      title: "تسجيل الدخول إلى المنصة",
      sub: "أدخل اسمك الكامل بالفرنسية ورقم تسجيلك. إذا لم يكن حسابك موجوداً، أنشئ حساباً جديداً.",
      name: "الاسم الكامل (بالفرنسية)",
      namePh: "Ex. : Mohamed Ahmed Salem",
      reg: "رقم التسجيل",
      regPh: "رقم التسجيل الجامعي",
      spec: "التخصص",
      level: "المستوى",
      specPh: "اختر التخصص",
      levelPh: "اختر المستوى",
      go: "تسجيل الدخول",
      createGo: "إنشاء حساب",
      createTitle: "إنشاء حساب طالب",
      createIntro:
        "لم نعثر على حساب بهذا الرقم. أدخل بياناتك لإنشاء حساب على المنصة.",
      backLogin: "العودة لتسجيل الدخول",
      checking: "جاري التحقق...",
      note: "يمكن استخدام حسابك على هاتف واحد وحاسوب واحد في الوقت نفسه.",
      lang: "Français",
      pendingT: "طلبك قيد المراجعة",
      pendingD:
        "حسابك قيد المراجعة. يمكنك تسجيل الدخول بعد اعتماد المشرف له.",
      check: "تحقق الآن",
      other: "استخدام حساب آخر",
      waiting: "بانتظار موافقة المشرف...",
      rejected:
        "تم رفض هذا الحساب من طرف المشرف. يرجى التسجيل بحساب صالح (اسم كامل ورقم تسجيل صحيحين).",
      bad_name: "اكتب اسمك الكامل (3 أحرف على الأقل).",
      bad_name_fr: "اكتب الاسم الكامل بالحروف الفرنسية.",
      device_in_use:
        "هذا الحساب مفتوح بالفعل على جهاز آخر من النوع نفسه. سجّل الخروج من ذلك الجهاز أولاً أو اطلب من المشرف إنهاء جلسته.",
      device_in_use_phone:
        "توجد جلسة نشطة لهذا الحساب على هاتف آخر. أنهِ الجلسة على الهاتف الآخر، أو أرسل بلاغاً للمشرف إذا لم تكن أنت.",
      device_in_use_computer:
        "توجد جلسة نشطة لهذا الحساب على حاسوب آخر. أنهِ الجلسة على الحاسوب الآخر، أو أرسل بلاغاً للمشرف إذا لم تكن أنت.",
      reportDevice: "إرسال بلاغ للمشرف عن انتحال الحساب",
      reportImgLabel: "إرفاق صورة من إفادة التسجيل (اختياري)",
      reportImgHint: "صورة واضحة لإفادة تسجيلك تساعد المشرف على التحقق من أنك صاحب الحساب.",
      reportImgRemove: "إزالة الصورة",
      reportSend: "إرسال البلاغ",
      reportCancel: "إلغاء",
      reportImgBad: "اختر صورة JPG أو PNG أو WebP.",
      bad_image: "تعذر قبول الصورة المرفقة. جرّب صورة أخرى أو أرسل البلاغ بدونها.",
      reportPrompt: "اكتب رسالة للمشرف توضّح المشكلة:",
      reportDefault: "أعتقد أن شخصاً آخر سجّل حسابي على جهاز آخر دون إذني.",
      reportSending: "جارٍ إرسال البلاغ...",
      report_sent: "تم إرسال البلاغ للمشرف. سيراجع الجهاز الآخر ويمكنه حظره نهائياً.",
      report_banned: "تمت معالجة بلاغك: حظر المشرف الجهاز الآخر. يمكنك الآن إعادة تسجيل الدخول بهذا الحساب.",
      report_unbanned: "ألغى المشرف حظر الجهاز المرتبط بالبلاغ. يمكنك الآن إعادة تسجيل الدخول.",
      report_rejected: "تم رفض البلاغ بعد مراجعته. إذا كانت المشكلة مستمرة، تواصل مع المشرف.",
      retry_login: "إعادة تسجيل الدخول الآن",
      report_too_short: "اكتب رسالة أطول قليلاً لتوضيح المشكلة.",
      report_not_eligible: "تعذّر التحقق من ملكية هذا الحساب لإرسال البلاغ.",
      no_active_conflict: "لم تعد توجد جلسة أخرى نشطة يمكن الإبلاغ عنها.",
      device_banned: "تم حظر هذا الجهاز نهائياً من التسجيل في المجتمع.",
      account_exists: "هذا الحساب موجود بالفعل. استخدم تسجيل الدخول.",
      needs_registration: "لم يتم العثور على حسابك. يمكنك إنشاء حساب جديد الآن.",
      bad_reg: "اكتب رقم التسجيل بشكل صحيح.",
      bad_reg_format: "رقم التسجيل يجب أن يكون بالشكل Ixxxxx (حرف I متبوعاً بخمسة أرقام).",
      registration_disabled: "إنشاء الحسابات الجديدة متوقف حالياً. يرجى التواصل مع المشرف.",
      bad_scope: "اختر التخصص والمستوى الصحيحين.",
      scope_mismatch: "التخصص أو المستوى لا يطابق بيانات حسابك.",
      name_mismatch: "الاسم لا يطابق رقم التسجيل هذا. تأكد من كتابة اسمك الكامل كما هو مسجّل.",
      too_many_attempts: "محاولات كثيرة غير صحيحة. أعد المحاولة بعد 15 دقيقة.",
      busy: "عدد الطلبات كبير حالياً، حاول بعد قليل.",
      offline: "تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.",
      setup: "نظام التسجيل قيد التفعيل. يرجى المحاولة لاحقاً.",
      hello: "مرحباً بك في مجتمع UNEM ISCAE",
      helloSub: "الاتحاد الوطني لطلبة موريتانيا — المعهد العالي للمحاسبة وإدارة المؤسسات",
      start: "ابدأ",
      back: "مرحباً",
    },
    fr: {
      guest: "Continuer en tant qu’invité",
      title: "Connexion à la plateforme",
      sub: "Saisissez votre nom complet en français et votre numéro d’inscription. Si votre compte n’existe pas, créez-le.",
      name: "Nom complet (en français)",
      namePh: "Ex. : Mohamed Ahmed Salem",
      reg: "Numéro d’inscription",
      regPh: "Numéro d’inscription universitaire",
      spec: "Filière",
      level: "Niveau",
      specPh: "Choisissez une filière",
      levelPh: "Choisissez un niveau",
      go: "Se connecter",
      createGo: "Créer un compte",
      createTitle: "Créer un compte étudiant",
      createIntro:
        "Aucun compte n’a été trouvé pour ce numéro. Saisissez vos informations pour créer votre compte.",
      backLogin: "Retour à la connexion",
      checking: "Vérification...",
      note: "Votre compte peut être utilisé sur un téléphone et un ordinateur à la fois.",
      lang: "العربية",
      pendingT: "Votre demande est en cours d’examen",
      pendingD:
        "Votre compte est en cours de vérification. Vous pourrez vous connecter après validation.",
      check: "Vérifier maintenant",
      other: "Utiliser un autre compte",
      waiting: "En attente de l’approbation de l’administrateur...",
      rejected:
        "Ce compte a été refusé par l’administrateur. Veuillez vous inscrire avec un compte valide (nom complet et numéro d’inscription corrects).",
      bad_name: "Saisissez votre nom complet (3 caractères minimum).",
      bad_name_fr: "Saisissez votre nom complet en lettres françaises.",
      device_in_use:
        "Ce compte est déjà connecté sur un autre appareil du même type. Déconnectez-vous de cet appareil ou demandez à un administrateur de fermer sa session.",
      device_in_use_phone:
        "Une session de ce compte est active sur un autre téléphone. Fermez la session sur cet autre téléphone ou signalez le problème à l’administrateur si vous n’en êtes pas à l’origine.",
      device_in_use_computer:
        "Une session de ce compte est active sur un autre ordinateur. Fermez la session sur cet autre ordinateur ou signalez le problème à l’administrateur si vous n’en êtes pas à l’origine.",
      reportDevice: "Signaler une usurpation à l’administrateur",
      reportImgLabel: "Joindre une photo de votre attestation d’inscription (facultatif)",
      reportImgHint: "Une photo lisible de votre attestation aide l’administrateur à vérifier que vous êtes le titulaire du compte.",
      reportImgRemove: "Retirer la photo",
      reportSend: "Envoyer le signalement",
      reportCancel: "Annuler",
      reportImgBad: "Choisissez une image JPG, PNG ou WebP.",
      bad_image: "Impossible d’accepter l’image jointe. Essayez-en une autre ou envoyez sans image.",
      reportPrompt: "Écrivez un message à l’administrateur pour expliquer le problème :",
      reportDefault: "Je pense qu’une autre personne a enregistré mon compte sur un autre appareil sans mon autorisation.",
      reportSending: "Envoi du signalement...",
      report_sent: "Signalement envoyé. L’administrateur peut vérifier et bannir définitivement l’autre appareil.",
      report_banned: "Votre signalement a été traité : l’autre appareil a été bloqué. Vous pouvez maintenant vous reconnecter.",
      report_unbanned: "L’administrateur a annulé le blocage lié au signalement. Vous pouvez vous reconnecter.",
      report_rejected: "Le signalement a été rejeté après examen. Contactez l’administrateur si le problème persiste.",
      retry_login: "Se reconnecter maintenant",
      report_too_short: "Écrivez un message un peu plus détaillé.",
      report_not_eligible: "Impossible de vérifier la propriété de ce compte.",
      no_active_conflict: "Aucune autre session active à signaler.",
      device_banned: "Cet appareil est définitivement banni de l’inscription à la communauté.",
      account_exists: "Ce compte existe déjà. Utilisez la connexion.",
      needs_registration: "Aucun compte trouvé. Vous pouvez en créer un maintenant.",
      bad_reg: "Saisissez correctement le numéro d’inscription.",
      bad_reg_format: "Le numéro doit être au format Ixxxxx (la lettre I suivie de cinq chiffres).",
      registration_disabled: "La création de nouveaux comptes est actuellement désactivée. Contactez l’administrateur.",
      bad_scope: "Choisissez une filière et un niveau valides.",
      scope_mismatch: "La filière ou le niveau ne correspond pas à votre compte.",
      name_mismatch:
        "Le nom ne correspond pas à ce numéro d’inscription. Vérifiez votre nom complet tel qu’il est enregistré.",
      too_many_attempts: "Trop de tentatives incorrectes. Réessayez dans 15 minutes.",
      busy: "Trop de demandes pour le moment, réessayez dans un instant.",
      offline: "Connexion au serveur impossible. Vérifiez Internet puis réessayez.",
      setup: "Le système d’inscription est en cours d’activation. Réessayez plus tard.",
      hello: "Bienvenue dans la communauté UNEM ISCAE",
      helloSub: "Union Nationale des Étudiants de Mauritanie — ISCAE",
      start: "Commencer",
      back: "Bienvenue",
    },
  };
  function t(k) {
    return T[lang()][k] || k;
  }
  function reportNoticeKey(row) {
    return row && row.id && row.status
      ? "unem_report_notice:" + String(row.id) + ":" + String(row.status)
      : "";
  }
  function reportNoticeSeen(row) {
    var k = reportNoticeKey(row);
    try { return !!k && ls(k) === "1"; } catch (e) { return false; }
  }
  function markReportNoticeSeen(row) {
    var k = reportNoticeKey(row);
    if (k) ls(k, "1");
  }
  function showReportNoticeOnce(row, messageKey) {
    if (!row || reportNoticeSeen(row)) { showErr(""); return false; }
    showErr(messageKey);
    markReportNoticeSeen(row);
    return true;
  }

  /* ---------- الاتصال بقاعدة البيانات (بدون مكتبات) ---------- */
  function sessionId() {
    var id;
    try {
      id = ls("unem_student_session_id");
      if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
        id = uuid();
        ls("unem_student_session_id", id);
      }
    } catch (e) {
      id = uuid();
    }
    return id;
  }
  function deviceType() {
    try {
      var ua = navigator.userAgent || "";
      return (navigator.userAgentData && navigator.userAgentData.mobile) ||
        /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua) ||
        (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
        ? "phone"
        : "computer";
    } catch (e) {
      return "computer";
    }
  }
  // Both pages use the same server-verified list as community rooms.
  var IS_SCHEDULES = /^\/emplois(?:\.html|\/)?$/.test(location.pathname);
  function studyLevels(record) {
    if (!record || record.promo) return [];
    var seen = new Set(), list = [];
    var source = Array.isArray(record.enrollments) ? record.enrollments : [record];
    source.forEach(function (row) {
      var spec = String(row?.spec || "").trim().toUpperCase();
      var level = String(row?.level || "").trim().toUpperCase();
      if (!/^[A-Z0-9_]+$/.test(spec) || !/^(L[123]|M[12])$/.test(level)) return;
      var key = spec + ":" + level;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({spec: spec, level: level});
    });
    return list;
  }
  function matchesStudyLevel(scope, track, level) {
    var l = String(level || "").trim().toUpperCase();
    function canonical(value) {
      var code = String(value || "").trim().toUpperCase();
      // The schedule service stores RT as RIT. Keep the registration code unchanged.
      if (code === "RIT") return "RT";
      return /^M[12]$/.test(l) ? code.replace(/^MASTER[ _-]/, "") : code;
    }
    return scope.level === l && canonical(scope.spec) === canonical(track);
  }
  function rpc(action, args, legacy) {
    args = args || {};
    if (["login", "create", "status", "logout", "end_session"].indexOf(action) >= 0) {
      args.session_id = sessionId();
      args.device_type = deviceType();
    }
    var study = action === "status" && (IS_SCHEDULES || IS_SPACE) && !legacy;
    return fetch(SB_URL + "/rest/v1/rpc/" + (study ? "student_study_status" : "student_gate"), {
      cache: "no-store",
      signal: typeof window.AbortSignal?.timeout === "function" ? AbortSignal.timeout(10000) : undefined,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SB_KEY,
        Authorization: "Bearer " + SB_KEY,
      },
      body: JSON.stringify({ p_token: token(), p_action: study ? undefined : action, p_args: args }),
    }).then(function (r) {
      if (study && r.status === 404) return rpc(action, args, true);
      return r
        .json()
        .catch(function () {
          return {};
        })
        .then(function (j) {
          if (!r.ok) {
            var e = new Error((j && j.message) || "http_" + r.status);
            e.code = (j && j.code) || r.status;
            throw e;
          }
          return j;
        });
    });
  }
  function isSetupError(e) {
    return (
      e &&
      (e.code === "PGRST202" ||
        e.code === 404 ||
        /student_gate|schema cache/i.test(String(e.message)))
    );
  }

  /* ---------- حالة محلية ---------- */
  function cached() {
    try {
      var s = JSON.parse(ls(K_STUDENT) || "null");
      return s && s.status === "approved" && s.name && s.reg && ls(K_TOKEN) && !ls("unem_signed_out") ? s : null;
    } catch (e) {
      return null;
    }
  }
  function forget() {
    verifiedReg = null;
    // Keep the token, including on banned devices.
    ls(K_STUDENT, null);
    ls("unem_student_avatar", null);
    window.UNEM_STUDENT = null;
    passed = false;
    clearInterval(pollTimer);
    clearInterval(reportTimer);
    window.dispatchEvent(new CustomEvent("unem:student", { detail: null }));
  }
  function evictBannedStudent() {
    forget();
    state = "form";
    lastMsg = t("device_banned");
    if (IS_LOGIN) render();
    else location.replace("/login");
  }

  var root = null,
    state = "form",
    pollTimer = null,
    reportTimer = null,
    busy = false,
    passed = false,
    lastMsg = "";

  var CSS =
    "#unem-gate{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto;" +
    "background:radial-gradient(1200px 600px at 80% -10%,rgba(245,185,66,.18),transparent),linear-gradient(160deg,#0b3d2a,#0f5132 55%,#15803d);font-family:Tajawal,system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a}" +
    "#unem-gate *{box-sizing:border-box}" +
    "#unem-gate .g-card{width:min(430px,100%);background:#fff;border-radius:24px;padding:26px 22px;box-shadow:0 30px 70px rgba(0,0,0,.35);text-align:center;margin:auto}" +
    "#unem-gate.dk .g-card{background:#1e293b;color:#f1f5f9}" +
    "#unem-gate .g-logo{width:72px;height:72px;border-radius:18px;object-fit:cover;box-shadow:0 8px 22px rgba(15,81,50,.3)}" +
    "#unem-gate h2{margin:12px 0 4px;font-size:1.35rem;font-weight:800}" +
    "#unem-gate p.s{margin:0 0 14px;font-size:.88rem;line-height:1.7;color:#64748b}#unem-gate.dk p.s{color:#94a3b8}" +
    "#unem-gate label{display:block;text-align:start;font-size:.8rem;font-weight:700;margin:10px 0 5px}" +
    "#unem-gate input{width:100%;padding:13px 14px;border:1.5px solid #cbd5e1;border-radius:13px;font:inherit;font-size:1rem;background:#f8fafc;color:#0f172a;outline:none}" +
    "#unem-gate.dk input{background:#0f172a;color:#f1f5f9;border-color:#334155}#unem-gate input:focus{border-color:#15803d;box-shadow:0 0 0 3px rgba(21,128,61,.18)}" +
    "#unem-gate select{width:100%;padding:12px;border:1.5px solid #cbd5e1;border-radius:13px;font:inherit;background:#f8fafc;color:#0f172a;outline:none}#unem-gate.dk select{background:#0f172a;color:#f1f5f9;border-color:#334155}#unem-gate select option{background:#f8fafc;color:#0f172a}#unem-gate.dk select option{background:#0f172a;color:#f1f5f9}" +
    "#unem-gate .g-btn{width:100%;margin-top:16px;padding:14px;border:0;border-radius:13px;font:inherit;font-weight:800;font-size:1.05rem;cursor:pointer;background:linear-gradient(135deg,#0f5132,#15803d);color:#fff;box-shadow:0 8px 20px rgba(15,81,50,.3)}" +
    "#unem-gate .g-btn:disabled{opacity:.6;cursor:default}" +
    "#unem-gate .g-btn.alt{background:transparent;color:inherit;border:1.5px solid #cbd5e1;box-shadow:none;margin-top:10px;font-size:.92rem;font-weight:700}" +
    "#unem-gate .g-err{margin-top:12px;padding:10px 12px;border-radius:12px;background:#fee2e2;color:#991b1b;font-size:.85rem;font-weight:700;line-height:1.6;text-align:start}" +
    "#unem-gate .g-note{margin-top:12px;font-size:.74rem;color:#64748b}" +
    "#unem-gate .g-top{display:flex;justify-content:space-between;gap:8px;margin-top:14px}" +
    "#unem-gate .g-link{background:none;border:0;color:#15803d;font:inherit;font-weight:700;font-size:.82rem;cursor:pointer;padding:6px}#unem-gate.dk .g-link{color:#f5b942}" +
    "#unem-gate .g-spin{width:44px;height:44px;border-radius:50%;border:4px solid #d1fae5;border-top-color:#15803d;margin:14px auto;animation:ugspin 1s linear infinite}" +
    "@keyframes ugspin{to{transform:rotate(360deg)}}" +
    "#unem-welcome{position:fixed;inset:0;z-index:2147483100;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(2,6,23,.62);backdrop-filter:blur(6px);font-family:Tajawal,system-ui,sans-serif}" +
    "#unem-welcome .w{background:linear-gradient(145deg,#0b3d2a,#15803d);color:#fff;border-radius:26px;padding:30px 24px;width:min(420px,100%);text-align:center;box-shadow:0 30px 70px rgba(0,0,0,.45);border:1px solid rgba(245,185,66,.5);animation:ugpop .45s cubic-bezier(.2,.9,.3,1.3)}" +
    "#unem-welcome .e{width:66px;height:66px;margin:0 auto 8px;border-radius:50%;display:grid;place-items:center;color:#f5b942;background:rgba(245,185,66,.14);border:1px solid rgba(245,185,66,.55);box-shadow:0 0 0 6px rgba(245,185,66,.08)}#unem-welcome h3{margin:8px 0 2px;font-size:1.05rem;font-weight:700;opacity:.9}#unem-welcome h2{margin:6px 0 4px;font-size:1.55rem;font-weight:800;color:#f5b942;word-break:break-word;line-height:1.5}#unem-welcome p{margin:0 0 16px;opacity:.85;font-size:.88rem}" +
    "#unem-welcome button{border:0;border-radius:12px;padding:11px 28px;font:inherit;font-weight:800;background:#f5b942;color:#3b2a00;cursor:pointer}" +
    "#unem-welcome-pill{position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483100;max-width:92vw;background:rgba(11,61,42,.96);color:#fff;border:1px solid rgba(245,185,66,.55);border-radius:999px;padding:9px 18px;font:700 .88rem Tajawal,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3);animation:ugpop .4s ease-out;white-space:nowrap;overflow:hidden;display:flex;align-items:center;gap:9px}#unem-welcome-pill .ic{flex:none;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:#f5b942;color:#3b2a00}#unem-welcome-pill .lb{flex:none;opacity:.85;font-weight:600}#unem-welcome-pill .nm{min-width:0;overflow:hidden;text-overflow:ellipsis;color:#f5b942;font-weight:800}" +
    "@keyframes ugpop{from{opacity:0;transform:translate(0,12px) scale(.94)}to{opacity:1;transform:none}}#unem-welcome-pill{animation-name:ugdrop}@keyframes ugdrop{from{opacity:0;top:-40px}to{opacity:1}}";

  function addCss() {
    if (document.getElementById("unem-gate-css")) return;
    var st = document.createElement("style");
    st.id = "unem-gate-css";
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }
  function mount() {
    addCss();
    if (!root) {
      root = document.createElement("div");
      root.id = "unem-gate";
      root.setAttribute("role", "main");
      root.setAttribute("aria-labelledby", "ug-title");
      document.documentElement.appendChild(root);
    }
    root.className = ls("unem_theme") === "dark" ? "dk" : "";
    root.dir = lang() === "ar" ? "rtl" : "ltr";
    root.lang = lang();
    document.documentElement.lang = root.lang;
    document.documentElement.dir = root.dir;
    document.title = t("title") + " | UNEM ISCAE";
    return root;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function head(titleKey, subKey) {
    return (
      '<img class="g-logo" src="/legacy/app/img/unem-logo-192.png" alt="UNEM ISCAE" onerror="this.style.display=\'none\'">' +
      '<h2 id="ug-title">' +
      esc(t(titleKey)) +
      "</h2>" +
      (subKey ? '<p class="s">' + esc(t(subKey)) + "</p>" : "")
    );
  }
  function topBar() {
    return (
      '<button type="button" class="g-btn alt" id="ug-guest">' + esc(t("guest")) + '</button>' +
      '<div class="g-top"><button type="button" class="g-link" id="ug-lang">' +
      esc(t("lang")) +
      "</button></div>"
    );
  }
  function bindTop() {
    var l = document.getElementById("ug-lang");
    if (l)
      l.onclick = function () {
        var nl = lang() === "ar" ? "fr" : "ar";
        ls(K_LANG, nl);
        try {
          if (typeof window.setLanguage === "function") window.setLanguage(nl);
        } catch (e) {}
        render();
      };
    document.getElementById("ug-guest").onclick = function () {
      if (busy) return;
      if (cached()) { forget(); ls("unem_signed_out","1"); }
      tab(K_GUEST, "1");
      enter(true);
    };
  }

  function render() {
    mount();
    if (state === "pending") return renderPending();
    if (state === "checking-account") {
      root.innerHTML =
        '<div class="g-card">' +
        head("title", "sub") +
        '<div class="g-spin"></div><div class="g-note">' +
        esc(t("checking")) +
        "</div>" +
        topBar() +
        "</div>";
      bindTop();
      return;
    }
    var oldName = document.getElementById("ug-name"),
      oldReg = document.getElementById("ug-reg");
    var name = oldName ? oldName.value : window.__unemGateName || "",
      reg = oldReg ? oldReg.value : window.__unemGateReg || "";
    var creating = state === "create-form";
    var scopes = [
      ["BA", "BA"],
      ["FC", "FC"],
      ["TCM", "TCM"],
      ["GRH", "GRH"],
      ["SAE", "SAE"],
      ["IG", "IG"],
      ["RT", "RT"],
      ["DI", "DI"],
      ["MASTER_FC", "Master FC"],
      ["MASTER_IG", "Master IG"],
    ];
    var specValue = ls("unem_student_spec") || "BA",
      levelList = /^MASTER_/.test(specValue) ? ["M1", "M2"] : ["L1", "L2", "L3"],
      savedLevel = ls("unem_student_level"),
      levelValue =
        ls("unem_student_level_spec") === specValue && levelList.indexOf(savedLevel) >= 0
          ? savedLevel
          : "";
    var scopeOpts = scopes
      .map(function (x) {
        return (
          '<option value="' +
          x[0] +
          '"' +
          (x[0] === specValue ? " selected" : "") +
          ">" +
          x[1] +
          "</option>"
        );
      })
      .join("");
    root.innerHTML =
      '<div class="g-card">' +
      head(creating ? "createTitle" : "title", creating ? "createIntro" : "sub") +
      '<form id="ug-form" autocomplete="on" novalidate>' +
      '<label for="ug-name">' +
      esc(t("name")) +
      '</label><input id="ug-name" name="name" autocomplete="name" maxlength="80" placeholder="' +
      esc(t("namePh")) +
      '" required>' +
      '<label for="ug-reg">' +
      esc(t("reg")) +
      '</label><input id="ug-reg" name="reg" inputmode="text" autocomplete="off" maxlength="30" placeholder="' +
      esc(t("regPh")) +
      '" dir="ltr" style="text-align:start" required>' +
      (creating
        ? '<label for="ug-spec">' +
          esc(t("spec")) +
          '</label><select id="ug-spec" name="spec" autocomplete="off">' +
          scopeOpts +
          '</select><label for="ug-level">' +
          esc(t("level")) +
          '</label><select id="ug-level" name="level" autocomplete="off" required>' +
          (!levelValue
            ? '<option value="" selected disabled>' + esc(t("levelPh")) + "</option>"
            : "") +
          levelList
            .map(function (x) {
              return (
                '<option value="' +
                x +
                '"' +
                (x === levelValue ? " selected" : "") +
                ">" +
                x +
                "</option>"
              );
            })
            .join("") +
          "</select>"
        : "") +
      '<div role="alert" class="g-err" id="ug-err" style="display:' +
      (lastMsg ? "block" : "none") +
      '">' +
      esc(lastMsg) +
      "</div>" +
      '<button class="g-btn" id="ug-go" type="submit">' +
      esc(t(creating ? "createGo" : "go")) +
      "</button>" +
      (creating
        ? '<button class="g-btn alt" id="ug-back" type="button">' +
          esc(t("backLogin")) +
          "</button>"
        : "") +
      "</form>" +
      (!creating ? '<div class="g-note">' + esc(t("note")) + "</div>" : "") +
      topBar() +
      "</div>";
    document.getElementById("ug-name").value = name;
    document.getElementById("ug-reg").value = reg;
    if (creating) {
      document.getElementById("ug-spec").onchange = function () {
        var s = this.value,
          lsv = /^MASTER_/.test(s) ? ["M1", "M2"] : ["L1", "L2", "L3"],
          sel = document.getElementById("ug-level");
        sel.innerHTML =
          '<option value="" selected disabled>' +
          esc(t("levelPh")) +
          "</option>" +
          lsv
            .map(function (x) {
              return '<option value="' + x + '">' + x + "</option>";
            })
            .join("");
        sel.value = "";
        ls("unem_student_spec", s);
        ls("unem_student_level", null);
        ls("unem_student_level_spec", null);
      };
      document.getElementById("ug-level").onchange = function () {
        ls("unem_student_level", this.value);
        ls("unem_student_level_spec", document.getElementById("ug-spec").value);
      };
      document.getElementById("ug-back").onclick = function () {
        state = "form";
        lastMsg = "";
        render();
      };
    }
    document.getElementById("ug-form").onsubmit = function (e) {
      e.preventDefault();
      submit(creating);
    };
    bindTop();
  }
  function showErr(k) {
    lastMsg = k ? t(k) : "";
    var e = document.getElementById("ug-err");
    if (e) {
      e.innerHTML = esc(lastMsg);
      if (["device_in_use", "device_in_use_phone", "device_in_use_computer"].indexOf(k) >= 0) {
        e.innerHTML +=
          '<button type="button" id="ug-report" style="display:block;margin:10px auto 0;padding:8px 12px;border:0;border-radius:10px;background:#b91c1c;color:#fff;font:inherit;font-weight:700;cursor:pointer">' +
          esc(t("reportDevice")) +
          "</button>";
        document.getElementById("ug-report").onclick = window.unemReportDevice;
      }
      if (k === "report_banned" || k === "report_unbanned") {
        e.innerHTML +=
          '<button type="button" id="ug-retry-login" style="display:block;margin:10px auto 0;padding:8px 12px;border:0;border-radius:10px;background:#15803d;color:#fff;font:inherit;font-weight:700;cursor:pointer">' +
          esc(t("retry_login")) +
          "</button>";
        document.getElementById("ug-retry-login").onclick = function () {
          var f = document.getElementById("ug-form");
          if (f) f.requestSubmit();
          else { state = "form"; lastMsg = ""; render(); }
        };
      }
      e.style.display = lastMsg ? "block" : "none";
    }
  }

  function shrinkReportImage(file) {
    return new Promise(function (ok, bad) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        try {
          var side = 1400, q = 0.72, tries = 0;
          (function attempt() {
            var w = im.naturalWidth, h = im.naturalHeight, k = Math.min(1, side / Math.max(w, h));
            var c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
            c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
            var data = c.toDataURL("image/jpeg", q);
            if (data.length > 800000 && tries < 5) { tries++; side = Math.round(side * 0.8); q = Math.max(0.5, q - 0.05); return attempt(); }
            URL.revokeObjectURL(u);
            data.length > 850000 ? bad(new Error("big")) : ok(data);
          })();
        } catch (e) { URL.revokeObjectURL(u); bad(e); }
      };
      im.onerror = function () { URL.revokeObjectURL(u); bad(new Error("bad_image")); };
      im.src = u;
    });
  }

  function sendDeviceReport(msg, image) {
    busy = true;
    showErr("reportSending");
    var args = {
      name: window.__unemGateName || "",
      reg: window.__unemGateReg || "",
      device_type: deviceType(),
      message: msg,
    };
    if (image) args.image = image;
    rpc("report_device_in_use", args)
      .then(function (d) {
        busy = false;
        if (d && d.submitted) {
          showErr("report_sent");
          clearInterval(reportTimer);
          reportTimer = setInterval(checkReportStatus, 8000);
          setTimeout(checkReportStatus, 300);
        } else showErr(d && d.error ? d.error : "offline");
      })
      .catch(function () {
        busy = false;
        showErr("offline");
      });
  }

  window.unemReportDevice = function () {
    if (busy) return;
    if (document.getElementById("ug-report-dlg")) return;
    var rtl = lang() !== "fr";
    var ov = document.createElement("div");
    ov.id = "ug-report-dlg";
    ov.setAttribute("dir", rtl ? "rtl" : "ltr");
    ov.style.cssText = "position:fixed;inset:0;z-index:2147483200;background:rgba(2,6,23,.72);display:flex;align-items:center;justify-content:center;padding:14px;font-family:inherit";
    ov.innerHTML =
      '<div style="width:100%;max-width:460px;max-height:92vh;overflow:auto;background:#fff;color:#0f172a;border-radius:16px;padding:16px;box-shadow:0 20px 50px rgba(0,0,0,.45)">' +
      '<b style="display:block;font-size:1.02rem;margin-bottom:8px">' + esc(t("reportDevice")) + "</b>" +
      '<label style="display:block;font-size:.88rem;margin-bottom:5px">' + esc(t("reportPrompt")) + "</label>" +
      '<textarea id="ug-rp-msg" maxlength="1000" rows="4" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;padding:9px;font:inherit;resize:vertical">' + esc(t("reportDefault")) + "</textarea>" +
      '<label style="display:block;font-size:.88rem;margin:10px 0 3px;font-weight:700">' + esc(t("reportImgLabel")) + "</label>" +
      '<div style="font-size:.76rem;color:#64748b;margin-bottom:6px">' + esc(t("reportImgHint")) + "</div>" +
      '<input id="ug-rp-file" type="file" accept="image/jpeg,image/png,image/webp" style="width:100%;font:inherit;font-size:.84rem">' +
      '<div id="ug-rp-prev" style="margin-top:8px"></div>' +
      '<div id="ug-rp-err" style="display:none;color:#b91c1c;font-size:.82rem;margin-top:6px"></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px">' +
      '<button type="button" id="ug-rp-send" style="flex:1;padding:10px;border:0;border-radius:10px;background:#b91c1c;color:#fff;font:inherit;font-weight:700;cursor:pointer">' + esc(t("reportSend")) + "</button>" +
      '<button type="button" id="ug-rp-cancel" style="padding:10px 14px;border:0;border-radius:10px;background:#e2e8f0;color:#0f172a;font:inherit;font-weight:700;cursor:pointer">' + esc(t("reportCancel")) + "</button>" +
      "</div></div>";
    document.documentElement.appendChild(ov);
    var image = null, working = false;
    var fileEl = document.getElementById("ug-rp-file"), prev = document.getElementById("ug-rp-prev"), errEl = document.getElementById("ug-rp-err");
    function err(k) { errEl.textContent = k ? t(k) : ""; errEl.style.display = k ? "block" : "none"; }
    function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
    document.getElementById("ug-rp-cancel").onclick = close;
    fileEl.onchange = function () {
      err(""); image = null; prev.innerHTML = "";
      var f = fileEl.files && fileEl.files[0];
      if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/i.test(f.type)) { fileEl.value = ""; return err("reportImgBad"); }
      working = true;
      shrinkReportImage(f).then(function (data) {
        working = false; image = data;
        prev.innerHTML = '<img alt="" src="' + data + '" style="max-height:110px;max-width:100%;border-radius:8px;border:1px solid #e2e8f0"> <button type="button" id="ug-rp-rm" style="margin-inline-start:8px;border:0;background:#e2e8f0;border-radius:8px;padding:5px 9px;font:inherit;font-size:.78rem;cursor:pointer">' + esc(t("reportImgRemove")) + "</button>";
        document.getElementById("ug-rp-rm").onclick = function () { image = null; prev.innerHTML = ""; fileEl.value = ""; };
      }).catch(function () { working = false; fileEl.value = ""; err("bad_image"); });
    };
    document.getElementById("ug-rp-send").onclick = function () {
      if (working) return;
      var msg = (document.getElementById("ug-rp-msg").value || "").trim();
      if (msg.length < 10) { err("report_too_short"); return; }
      close();
      sendDeviceReport(msg, image);
    };
  };

  function checkReportStatus() {
    if (document.hidden || busy) return;
    rpc("report_status").then(function (rows) {
      var d = Array.isArray(rows) ? rows[0] : null;
      if (!d) return;
      if (d.status === "banned") {
        clearInterval(reportTimer);
        showReportNoticeOnce(d, "report_banned");
      } else if (d.status === "unbanned") {
        clearInterval(reportTimer);
        showReportNoticeOnce(d, "report_unbanned");
      } else if (d.status === "rejected") {
        clearInterval(reportTimer);
        showReportNoticeOnce(d, "report_rejected");
      }
    }).catch(function () {});
  }

  function levelListForSpec(spec) {
    return /^MASTER_/.test(spec || "") ? ["M1", "M2"] : ["L1", "L2", "L3"];
  }

  function validRegistration(reg) {
    return /^I[1-9]\d{4}$/i.test(String(reg || "").trim());
  }

  function submit(creating) {
    if (busy) return;
    var name = (document.getElementById("ug-name").value || "").replace(/\s+/g, " ").trim();
    var reg = (document.getElementById("ug-reg").value || "").trim();
    var spec = creating ? document.getElementById("ug-spec").value : "",
      level = creating ? document.getElementById("ug-level").value : "";
    window.__unemGateName = name;
    window.__unemGateReg = reg;
    if (name.length < 3) return showErr("bad_name");
    if (!/[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]/.test(name)) return showErr("bad_name_fr");
    if (reg.length < 2) return showErr("bad_reg");
    if (!validRegistration(reg)) return showErr("bad_reg_format");
    if (creating && (!level || levelListForSpec(spec).indexOf(level) < 0))
      return showErr("bad_scope");
    ls("unem_student_spec", spec || ls("unem_student_spec") || "BA");
    if (creating) {
      ls("unem_student_level", level);
      ls("unem_student_level_spec", spec);
    }
    busy = true;
    document.querySelectorAll("#ug-guest,#ug-back,#ug-lang").forEach(function (b) { b.disabled = true; });
    showErr("");
    var button = document.getElementById("ug-go");
    button.disabled = true;
    button.textContent = t("checking");
    var request = creating
      ? rpc("create", { name: name, reg: reg, spec: spec, level: level })
      : rpc("lookup", { name: name, reg: reg });
    request
      .then(function (d) {
        if (d && d.needs_registration && d.registration_enabled !== false && !creating) {
          state = "create-form";
          lastMsg = "";
          render();
          busy = false;
          return;
        }
        if (d && d.found && !creating) {
          return rpc("login", { name: name, reg: reg }).then(function (result) {
            busy = false;
            handle(result);
          });
        }
        busy = false;
        if (d && d.status === "not_found" && d.registration_enabled !== false && !creating) {
          state = "create-form";
          lastMsg = "";
          render();
          return;
        }
        if (d && d.status === "not_found" && d.registration_enabled === false && !creating) {
          handle({ error: "registration_disabled" });
          return;
        }
        handle(d);
      })
      .catch(function (e) {
        busy = false;
        render();
        showErr(
          isSetupError(e)
            ? "setup"
            : e && e.message === "device_in_use"
              ? "device_in_use"
              : "offline",
        );
      });
  }

  function handle(d) {
    if (d && d.needs_registration && d.registration_enabled !== false) {
      state = "create-form";
      render();
      return;
    }
    if (d && d.error === "device_banned") {
      evictBannedStudent();
      return;
    }
    if (d && d.error) {
      render();
      if (d.error === "device_in_use") {
        return showErr(d.device_type === "phone" ? "device_in_use_phone" : d.device_type === "computer" ? "device_in_use_computer" : "device_in_use");
      }
      return showErr(d.error);
    }
    if (!d || d.status === "none") {
      state = "form";
      render();
      return;
    }
    if (d.status === "approved") return pass(d, true);
    if (d.status === "pending") {
      state = "pending";
      return render();
    }
    if (d.status === "rejected") {
      ls(K_STUDENT, null);
      state = "form";
      lastMsg = t("rejected");
      render();
      return;
    }
    state = "form";
    render();
  }

  function renderPending() {
    mount();
    root.innerHTML =
      '<div class="g-card">' +
      head("pendingT", "pendingD") +
      '<div class="g-spin"></div>' +
      '<div class="g-note" style="margin-top:0">' +
      esc(t("waiting")) +
      "</div>" +
      '<button class="g-btn" id="ug-chk" type="button">' +
      esc(t("check")) +
      "</button>" +
      '<button class="g-btn alt" id="ug-other" type="button">' +
      esc(t("other")) +
      "</button>" +
      topBar() +
      "</div>";
    document.getElementById("ug-chk").onclick = poll;
    document.getElementById("ug-other").onclick = function () {
      api.logout(true);
    };
    bindTop();
    clearInterval(pollTimer);
    pollTimer = setInterval(poll, 8000);
  }
  function poll() {
    if (leaving) return;
    if (document.hidden && pollTimer) return;
    rpc("status")
      .then(function (d) {
        if (d && d.error === "device_banned") {
          evictBannedStudent();
          return;
        }
        if (leaving) return;
        if (d && d.status === "approved") {
          clearInterval(pollTimer);
          pass(d, true);
        } else if (d && d.status === "rejected") {
          clearInterval(pollTimer);
          handle(d);
        } else if (!d || d.status === "none") {
          clearInterval(pollTimer);
          state = "form";
          render();
        }
      })
      .catch(function () {});
  }

  /* ---------- نجاح الدخول ---------- */
  function pass(d, first) {
    if (passed && !first) return;
    if (!d.name || !d.reg) { state = "form"; lastMsg = t("offline"); render(); return; }
    tab(K_GUEST, null);
    ls("unem_signed_out", null);
    passed = true;
    clearInterval(pollTimer);
    var s = {
      status: "approved",
      name: d.name,
      reg: d.reg,
      spec: d.spec,
      level: d.level,
      ts: Date.now(),
    };
    ls(K_STUDENT, JSON.stringify(s));
    window.UNEM_STUDENT = s;
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null;
    try {
      window.dispatchEvent(new CustomEvent("unem:student", { detail: s }));
    } catch (e) {}
    if (IS_LOGIN) { enter(false); return; }
    if (first) welcome(s, true);
    else welcomeOncePerSession(s);
  }
  function welcome(s, big) {
    function ready() {
      var old = document.getElementById("unem-welcome");
      if (old) old.remove();
      var w = document.createElement("div");
      w.id = "unem-welcome";
      w.dir = lang() === "ar" ? "rtl" : "ltr";
      w.innerHTML =
        '<div class="w"><div class="e"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 9 12 4 2 9l10 5 10-5Z"/><path d="M6 11.2V16c0 1.3 2.7 3 6 3s6-1.7 6-3v-4.8"/><path d="M22 9v6"/></svg></div><div style="font-size:.78rem;letter-spacing:.1em;font-weight:900;color:#a7f3d0">UNEM ISCAE</div><h3>' +
        esc(t("hello")) +
        "</h3><h2></h2><p>" +
        esc(t("helloSub")) +
        '</p><button type="button">' +
        esc(t("start")) +
        "</button></div>";
      w.querySelector("h2").textContent = s.name;
      var close = function () {
        if (w.parentNode) w.parentNode.removeChild(w);
      };
      w.querySelector("button").onclick = close;
      w.onclick = function (e) {
        if (e.target === w) close();
      };
      addCss();
      document.documentElement.appendChild(w);
      setTimeout(close, 6000);
      try {
        sessionStorage.setItem("unem_welcomed", "1");
      } catch (e) {}
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
    else ready();
  }
  function welcomeOncePerSession(s) {
    try {
      if (sessionStorage.getItem("unem_welcomed")) return;
      sessionStorage.setItem("unem_welcomed", "1");
    } catch (e) {}
    function ready() {
      addCss();
      var p = document.createElement("div");
      p.id = "unem-welcome-pill";
      p.innerHTML =
        '<span class="ic"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg></span><span class="lb"></span><b class="nm"></b>';
      p.querySelector(".lb").textContent = t("back");
      p.querySelector(".nm").textContent = s.name;
      document.documentElement.appendChild(p);
      setTimeout(function () {
        if (p.parentNode) p.parentNode.removeChild(p);
      }, 4200);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
    else ready();
  }

  /* ---------- المشرفون: يتجاوزون البوابة بعد تسجيل دخولهم الحقيقي ---------- */
  function staffWatch() {
    var hooked = false,
      n = 0;
    var iv = setInterval(function () {
      n++;
      try {
        if (
          !hooked &&
          typeof supabaseClient !== "undefined" &&
          supabaseClient &&
          supabaseClient.auth &&
          supabaseClient.auth.onAuthStateChange
        ) {
          hooked = true;
          supabaseClient.auth.onAuthStateChange(function (ev) {
            if (ev === "SIGNED_OUT") ls(K_STAFF, null);
          });
        }
        if (
          (typeof hasAdminDashboardAccess === "function" && hasAdminDashboardAccess()) ||
          (typeof canUpload === "function" && canUpload())
        ) {
          ls(K_STAFF, String(Date.now()));
          clearInterval(iv);
          passed = true;
          clearInterval(pollTimer);
          if (root && root.parentNode) root.parentNode.removeChild(root);
          root = null;
        }
      } catch (e) {}
      if (n > 40 && !root) clearInterval(iv);
    }, 400);
  }

  /* ---------- API عامة ---------- */
  var api = (window.UNEM_GATE = {
    studyLevels: studyLevels,
    matchesStudyLevel: matchesStudyLevel,
    student: function () {
      return cached();
    },
    /* يُستدعى من صفحة المجتمع بعد أن يؤكد الخادم أن الحساب الحالي مشرف:
       يُزيل نافذة التسجيل فوراً دون أي بيانات طالب. */
    staffPass: function () {
      passed = true;
      clearInterval(pollTimer);
      ls(K_STAFF, String(Date.now()));
      if (root && root.parentNode) root.parentNode.removeChild(root);
      root = null;
      try {
        window.dispatchEvent(new CustomEvent("unem:staff"));
      } catch (e) {}
    },
    guest: function () { return !cached() && tab(K_GUEST) === "1"; },
    login: function () {
      rememberPage();
      location.assign("/login");
    },
    logout: async function (stay) {
      if (leaving) return;
      leaving = true;
      // Unlink community alerts before releasing the device association.
      if (!IS_COMMUNITY && navigator.serviceWorker) {
        try {
          await Promise.race([unlinkPush(), new Promise(function (resolve) { setTimeout(resolve, 1200); })]);
        } catch (_) {}
      }
      ls("unem_signed_out", "1");
      tab(K_GUEST, null);
      forget();
      try { await rpc("logout"); } catch (_) {}
      if (stay && IS_LOGIN) {
        leaving = false;
        state = "form";
        lastMsg = "";
        window.__unemGateName = window.__unemGateReg = "";
        render();
      } else {
        tab("unem_return", null);
        location.replace("/login");
      }
    },
  });

  async function unlinkPush() {
    var registration = await navigator.serviceWorker.getRegistration("/");
    var sub = registration && registration.pushManager && await registration.pushManager.getSubscription();
    if (sub) await fetch(SB_URL + "/rest/v1/rpc/community_unlink_push", {
      method: "POST", cache: "no-store", keepalive: true,
      headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: "Bearer " + SB_KEY },
      body: JSON.stringify({ p_token: token(), p_endpoint: sub.endpoint }),
    });
  }
  var leaving = false, checking = null, lastCheck = 0, verifiedReg = null;
  var previousStudyLevels;
  function checkAccount(initial) {
    if (checking) return checking;
    var previous = cached();
    if (!previous || leaving) return Promise.resolve(null);
    lastCheck = Date.now();
    // /student verifies the same token on the server before looking up any grades.
    var request = IS_SPACE && initial ? fetch("/api/student", {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token(), session: sessionId(), device: deviceType() }),
      signal: typeof window.AbortSignal?.timeout === "function" ? AbortSignal.timeout(16000) : undefined,
    }).then(function (r) { if (!r.ok) throw Error("offline"); return r.json(); }) : rpc("status");
    checking = request.then(function (d) {
      if (leaving || !cached() || cached().reg !== previous.reg) return null;
      if (d && d.error === "device_banned") { evictBannedStudent(); return null; }
      if (!d || (!d.status && !d.error)) throw Error("offline");
      if (d.status !== "approved" || !d.name || !d.reg) {
        forget();
        rememberPage();
        location.replace("/login");
        return null;
      }
      var changed = ["reg","name","level","spec"].some(function (k) { return previous[k] !== d[k]; });
      if (IS_SPACE || IS_SCHEDULES) {
        var levels = JSON.stringify(studyLevels(d));
        if (previousStudyLevels !== undefined && previousStudyLevels !== levels) changed = true;
        previousStudyLevels = levels;
      }
      var current = { status: "approved", name: d.name, reg: d.reg, spec: d.spec, level: d.level, ts: Date.now() };
      window.UNEM_STUDENT = current;
      if (changed) {
        ls(K_STUDENT, JSON.stringify(current));
        if (!initial || previous.reg !== current.reg) { location.reload(); return null; }
        window.dispatchEvent(new CustomEvent("unem:student", { detail: current }));
      }
      verifiedReg = current.reg;
      passed = true;
      return d;
    }).catch(function () {
      // The public pages keep working offline. Never use a stale record for personal queries.
      return null;
    }).finally(function () { checking = null; });
    return checking;
  }
  function start() {
    if (IS_LOGIN) {
      if (!ls(K_TOKEN) || ls("unem_signed_out")) render();
      else begin();
      return;
    }
    if (IS_APP) {
      staffWatch();
    }
    var c = cached();
    if (!c && ls(K_STUDENT)) forget();
    if (c) {
      tab(K_GUEST, null);
      window.UNEM_STUDENT = c;
      return checkAccount(true);
    }
    if (IS_SPACE || (!api.guest() && !ls(K_STAFF))) {
      rememberPage();
      location.replace("/login");
    }
    return null;
  }
  function begin() {
    // تحقّق من الحساب المرتبط بالجهاز أولاً، ولا تعرض نموذج التسجيل للمسجّلين.
    state = "checking-account";
    render();
    rpc("status")
      .then(function (d) {
        if (passed || leaving) return;
        if (d && d.status !== "approved" && cached()) forget();
        if (d && d.report_status === "banned") {
          state = "form";
          render();
          showReportNoticeOnce({ id: d.report_id, status: d.report_status }, "report_banned");
          return;
        }
        if (d && d.report_status === "unbanned") {
          state = "form";
          render();
          showReportNoticeOnce({ id: d.report_id, status: d.report_status }, "report_unbanned");
          return;
        }
        if (d && d.report_status === "rejected") {
          state = "form";
          render();
          showReportNoticeOnce({ id: d.report_id, status: d.report_status }, "report_rejected");
          return;
        }
        if (d && d.error) { state = "form"; return handle(d); }
        if (d && d.status === "approved") pass(d, false);
        else if (d && d.status === "pending") {
          state = "pending";
          render();
        } else if (d && d.status === "rejected") {
          state = "form";
          lastMsg = t("rejected");
          render();
        } else {
          state = "form";
          render();
        }
      })
      .catch(function (e) {
        if (passed || leaving) return;
        state = "form";
        if (isSetupError(e)) lastMsg = t("setup");
        render();
      });
  }
  var sessionEnded = false;
  window.addEventListener("pagehide", function () {
    if (sessionEnded || !passed || !cached() || leaving) return;
    sessionEnded = true;
    try {
      fetch(SB_URL + "/rest/v1/rpc/student_gate", {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          apikey: SB_KEY,
          Authorization: "Bearer " + SB_KEY,
        },
        body: JSON.stringify({
          p_token: token(),
          p_action: "end_session",
          p_args: { session_id: sessionId() },
        }),
      });
    } catch (e) {}
    /* Keep the browser session id stable across tabs on this device. */
  });
  function refresh() {
    if (passed && !document.hidden && Date.now() - lastCheck > 15000) checkAccount(false);
  }
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pageshow", function (e) {
    if (e.persisted && !IS_LOGIN) location.reload();
  });
  window.addEventListener("storage", function (e) {
    if (e.key !== K_STUDENT && e.key !== null) return;
    if (!e.newValue && !IS_LOGIN && window.UNEM_STUDENT) {
      window.UNEM_STUDENT = null;
      location.replace("/login");
    } else if (e.newValue && (!window.UNEM_STUDENT || cached()?.reg !== window.UNEM_STUDENT.reg)) location.reload();
  });
  // Jitter avoids synchronizing thousands of heartbeats after a results announcement.
  if (!IS_LOGIN) setInterval(refresh, 55000 + Math.random() * 10000);
  // Hide by default, including old databases with a seeded enabled=true row.
  var isMembership = /^\/membership\/?$/.test(location.pathname);
  // The existing status check must validate this device before showing enrollment.
  api.ready = Promise.resolve(start());
  if (IS_APP || isMembership || IS_COMMUNITY) {
    function verifiedStudent() {
      return !leaving && !!verifiedReg && cached()?.reg === verifiedReg;
    }
    var tick, deadline, version = 0;
    api.membershipVisible = false;
    function showMembership(visible) {
      visible = visible === true && verifiedStudent();
      var changed = api.membershipVisible !== visible;
      api.membershipVisible = visible;
      var link = document.getElementById("membership-top-cta");
      if (link) {
        link.hidden = !visible;
        link.classList.toggle("is-hidden", !visible);
      }
      if (isMembership) document.documentElement.classList.toggle("enrollment-open", visible);
      if (changed) window.dispatchEvent(new CustomEvent("unem:membership", {detail: visible}));
    }
    async function readMembership() {
      var seq = ++version;
      await (checking || api.ready);
      if (seq !== version) return api.membershipVisible;
      if (!verifiedStudent()) {
        showMembership(false);
        if (isMembership && !leaving && (api.guest() || cached() || ls(K_STAFF))) location.replace("/");
        return false;
      }
      var controller = new AbortController();
      var timeout = setTimeout(function () { controller.abort(); }, 6500);
      var visible = false, delay = 90000 + Math.random() * 30000, closeIn = 0;
      clearTimeout(tick);
      try {
        var r = await fetch(SB_URL + "/rest/v1/rpc/membership_visibility", {
          method: "POST", credentials: "omit", cache: "no-store", signal: controller.signal,
          headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" },
          // Page visibility is the same for all signed-in students. No card lookup here.
          body: "{}"
        });
        var info = r.ok && await r.json();
        // Ignore card_access even when a cached or older API reports it as true.
        if (info && info.admin_controlled === true && info.enabled === true) {
          var now = Date.parse(info.server_now);
          var from = info.show_at == null ? -Infinity : Date.parse(info.show_at);
          var until = info.hide_at == null ? Infinity : Date.parse(info.hide_at);
          visible = info.visible === true && now >= from && now < until;
          if (visible && isMembership) delay = 12000 + Math.random() * 3000;
          if (visible && Number.isFinite(until)) closeIn = until - now;
          if (from > now) delay = Math.min(delay, from - now + 100);
        }
      } catch (_) { /* The rest of the platform stays available. */ }
      finally { clearTimeout(timeout); }
      if (seq !== version) return api.membershipVisible;
      clearTimeout(deadline);
      visible = visible && verifiedStudent();
      showMembership(visible);
      if (isMembership && !visible) {
        location.replace("/");
        return false;
      }
      if (closeIn && closeIn <= 2147483647) {
        deadline = setTimeout(function () {
          // Close before fetching again, even if the student holds a valid card.
          showMembership(false);
          readMembership();
        }, closeIn);
      }
      if (!document.hidden) tick = setTimeout(readMembership, delay);
      return visible;
    }
    api.membershipReady = readMembership();
    function resetMembership() {
      ++version;
      clearTimeout(tick);
      clearTimeout(deadline);
      showMembership(false);
    }
    window.addEventListener("unem:student", function (e) { if (!e.detail) resetMembership(); });
    document.addEventListener("DOMContentLoaded", function () { showMembership(api.membershipVisible); });
    function refreshMembership() {
      if (document.hidden) {
        clearTimeout(tick);
        if (isMembership) document.documentElement.classList.remove("enrollment-open");
        return;
      }
      if (isMembership) document.documentElement.classList.remove("enrollment-open");
      readMembership();
    }
    window.addEventListener("storage", function (e) {
      if (e.key === K_STUDENT || e.key === K_TOKEN || e.key === null) {
        if (!verifiedStudent() || e.key === K_TOKEN) resetMembership();
      }
      if (e.key === "unem_membership_change") {
        resetMembership();
        refreshMembership();
      }
    });
    window.addEventListener("pageshow", function (e) { if (e.persisted) refreshMembership(); });
    window.addEventListener("pagehide", resetMembership);
    document.addEventListener("visibilitychange", refreshMembership);
  }
})();
