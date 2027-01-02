/* Administration. All writes pass through permission-checked RPCs. */
window.UNEMOperations = (() => {
  const fr = () =>
    typeof currentLang !== "undefined"
      ? currentLang === "fr"
      : document.documentElement.lang === "fr";
  const tr = (ar, frLabel) => (fr() ? frLabel : ar);
  const node = (tag, value = "", className = "") => {
    const n = document.createElement(tag);
    n.textContent = value;
    n.className = className;
    return n;
  };
  const translate = {
    upload_files: "Ajouter des fichiers",
    delete_files: "Supprimer des fichiers",
    manage_file_order: "Ordre des fichiers",
    manage_document_types: "Types de documents",
    manage_whatsapp: "Groupes WhatsApp",
    manage_announcements: "Annonces",
    send_notifications: "Notifications",
    view_analytics: "Statistiques",
    view_student_registrations: "Consulter les inscriptions",
    manage_students: "Comptes étudiants",
    manage_schedules: "Emplois du temps",
    manage_curriculum_subjects: "Matières et programmes",
    manage_platform_settings: "Paramètres",
    manage_results: "Résultats",
    moderate_community: "Modérer les discussions",
    manage_cards: "Gestion complète des cartes, demandes et listes",
    upload_memberships: "Importer la liste des adhérents",
    view_memberships: "Consulter et télécharger la liste des adhérents",
    view_free_rooms: "Salles libres",
    manage_community: "Calendrier de la communauté",
    manage_registrations: "Inscriptions",
    manage_supervisors: "Gérer les superviseurs",
    view_audit: "Journal des droits",
    manage_automations: "Automatisations",
    view_student_logins: "Consulter les connexions étudiantes",
    manage_feedback: "Lire les messages des étudiants et les pièces jointes, et y répondre",
    manage_footer: "Configurer le pied de page MDA",
    manage_room_scopes: "Nommer les modérateurs de salons",
  };
  function action(label, handler, style = "") {
    const b = node("button", label, style);
    b.type = "button";
    b.onclick = async () => {
      if (b.disabled) return;
      b.disabled = true;
      try {
        await handler();
      } catch (e) {
        message(e);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function message(error) {
    const reason = String(error?.message || "");
    const msg = reason.includes("account_not_confirmed")
      ? tr("يجب تأكيد بريد الحساب أولاً.", "Confirmez d’abord l’adresse du compte.")
      : reason.includes("stale_")
        ? tr("تغيّر السجل. أعد تحميله قبل الحفظ.", "Les données ont changé. Rechargez la fiche.")
        : /forbidden|protected_role/.test(reason)
          ? tr("هذا الحساب محمي أو يتجاوز صلاحياتك.", "Compte protégé ou droits insuffisants.")
          : reason.includes("rate_limit")
            ? tr("أُرسل طلب حديث. انتظر خمس دقائق.", "Demande récente. Patientez cinq minutes.")
            : /42P01|PGRST20|schema cache/.test(reason)
              ? tr("يلزم تطبيق تحديث قاعدة البيانات أولاً.", "Mise à jour de la base nécessaire.")
              : tr(
                  "تعذّرت العملية. راجع الحقول والاتصال.",
                  "Échec. Vérifiez la saisie et la connexion.",
                );
    const s = document.getElementById("op-status");
    if (s) {
      s.textContent = msg;
      s.scrollIntoView({ block: "nearest" });
    }
  }
  async function request(q) {
    const { data, error } = await q;
    if (error) throw error;
    return data;
  }
  function panel(name) {
    const host = document.getElementById("admin-dashboard-page-content");
    const main = node("section", "", "unem-ops");
    main.dir = fr() ? "ltr" : "rtl";
    const status = node("p");
    status.id = "op-status";
    status.setAttribute("role", "status");
    main.append(node("h2", name), status);
    host.replaceChildren(main);
    return main;
  }
  async function rights() {
    const p = panel(tr("صلاحيات المشرفين", "Droits des superviseurs"));
    const form = node("form", "", "ops-row");
    const email = node("input");
    email.type = "email";
    email.required = true;
    email.placeholder = tr("البريد المؤكّد للمشرف", "Adresse confirmée du superviseur");
    email.setAttribute("aria-label", email.placeholder);
    const find = node("button", tr("فتح الحساب", "Ouvrir le compte"));
    const box = node("div"),
      directory = node("div", "", "ops-row");
    form.append(email, find);
    p.append(
      node(
        "p",
        tr(
          "اختر حسابًا مؤكدًا. يزيل التعليق جميع الصلاحيات المفوّضة.",
          "Choisissez un compte confirmé. La suspension retire tous ses droits délégués.",
        ),
      ),
      form,
      directory,
      box,
    );
    email.oninput = () => box.replaceChildren();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (find.disabled) return;
      find.disabled = true;
      const target = email.value.trim().toLowerCase();
      box.replaceChildren();
      try {
        const row = await request(
          supabaseClient
            .from("supervisor_permissions")
            .select("*")
            .eq("email", target)
            .maybeSingle(),
        );
        if (target !== email.value.trim().toLowerCase()) return;
        const grid = node("div", "", "ops-grid"),
          inputs = {};
        for (const [key, label] of ADMIN_PERMISSIONS) {
          const l = node("label");
          const item = node("input");
          item.type = "checkbox";
          item.checked = row?.[key] === true;
          item.disabled = !isAdmin() && (["manage_supervisors", "upload_memberships", "view_memberships"].includes(key) || !hasPermission(key));
          inputs[key] = item;
          l.append(item, document.createTextNode(fr() ? translate[key] : label));
          grid.append(l);
        }
        let saving = false;
        async function save(suspend) {
          if (saving || target !== email.value.trim().toLowerCase()) return;
          if (
            !confirm(
              (suspend
                ? tr("تعليق صلاحيات ", "Suspendre les droits de ")
                : tr("حفظ صلاحيات ", "Enregistrer les droits de ")) +
                target +
                " ?",
            )
          )
            return;
          saving = true;
          try {
            const grants = Object.fromEntries(
              Object.entries(inputs).map(([k, v]) => [k, v.checked]),
            );
            const saved = await supabaseClient.rpc("save_supervisor", {
              p_email: target,
              p_grants: grants,
              p_suspend: suspend,
              p_expected: row?.updated_at ?? null,
            });
            if (saved.error?.code === "PGRST202" && isAdmin() && !suspend && !row?.suspended) {
              // Older installations use the original admin-only, RLS-protected upsert.
              const legacy = Object.fromEntries(
                Object.entries(grants).filter(([key]) =>
                  row
                    ? Object.hasOwn(row, key)
                    : ![
                        "manage_community",
                        "manage_registrations",
                        "manage_supervisors",
                        "view_audit",
                        "manage_automations",
                        "view_student_logins",
                        "manage_room_scopes",
                        "manage_footer",
                      ].includes(key),
                ),
              );
              if (Object.keys(grants).some((key) => grants[key] && !Object.hasOwn(legacy, key)))
                throw Error(
                  tr(
                    "يلزم تحديث صلاحيات قاعدة البيانات أولاً.",
                    "Mettez à jour les droits de la base de données.",
                  ),
                );
              await request(
                supabaseClient
                  .from("supervisor_permissions")
                  .upsert({ email: target, ...legacy }, { onConflict: "email" }),
              );
            } else if (saved.error) throw saved.error;
            await rights();
            document.getElementById("op-status").textContent = tr(
              "حُفظ التغيير.",
              "Modification enregistrée.",
            );
          } finally {
            saving = false;
          }
        }
        const controls = node("div", "", "ops-row");
        for (const flag of [true, false])
          controls.append(
            action(
              flag
                ? tr("منح كل الصلاحيات", "Accorder toutes les permissions")
                : tr("إلغاء الكل", "Tout décocher"),
              () =>
                Object.values(inputs).forEach((i) => {
                  if (!i.disabled) i.checked = flag;
                }),
              "light",
            ),
          );
        const bottom = node("div", "", "ops-row");
        bottom.append(
          action(
            row?.suspended
              ? tr("إعادة التفعيل والحفظ", "Réactiver et enregistrer")
              : tr("حفظ الصلاحيات", "Enregistrer"),
            () => save(false),
          ),
        );
        if (row && !row.suspended)
          bottom.append(action(tr("تعليق الصلاحيات", "Suspendre"), () => save(true), "danger"));
        box.append(node("h3", target), controls, grid, bottom);
      } catch (error) {
        message(error);
      } finally {
        find.disabled = false;
      }
    };
    const users = await request(
      supabaseClient
        .from("supervisor_permissions")
        .select("email,suspended")
        .order("email")
        .limit(50),
    );
    for (const u of users)
      directory.append(
        action(
          u.email + (u.suspended ? " • " + tr("معلّق", "Suspendu") : ""),
          () => {
            email.value = u.email;
            form.requestSubmit();
          },
          "light",
        ),
      );
  }
  async function history() {
    const p = panel(tr("سجل تغييرات الصلاحيات", "Journal des droits"));
    const list = await request(
      supabaseClient
        .from("supervisor_events")
        .select("*")
        .order("occurred_at", { ascending: false })
        .limit(50),
    );
    if (!list.length)
      p.append(node("p", tr("لم تُسجّل تغييرات بعد.", "Aucun changement enregistré.")));
    for (const r of list) {
      const card = node("article");
      const date = new Date(r.occurred_at).toLocaleString(fr() ? "fr-FR" : "ar-MR");
      const labels = {
        grant: tr("منح", "Attribution"),
        change: tr("تعديل", "Modification"),
        suspend: tr("تعليق", "Suspension"),
        reactivate: tr("تفعيل", "Réactivation"),
      };
      card.append(
        node("b", date + " · " + labels[r.action]),
        node("p", tr("المشرف المنفّذ ", "Auteur ") + r.actor + " → " + r.subject_id),
      );
      const changes = ADMIN_PERMISSIONS.filter(
        ([k]) => !!r.before_flags[k] !== !!r.after_flags[k],
      ).map(([k, l]) => (r.after_flags[k] ? "+ " : "− ") + (fr() ? translate[k] : l));
      card.append(node("small", changes.join(" · ")));
      p.append(card);
    }
  }
  async function monitor() {
    const p = panel(tr("منشورات المعهد", "Publications de l’ISCAE"));
    const type = (k) =>
      k === "results" ? tr("النتائج", "Résultats") : tr("الجداول", "Emplois du temps");
    const [runs, docs] = await Promise.all([
      request(
        supabaseClient
          .from("iscae_runs")
          .select("*")
          .order("ran_at", { ascending: false })
          .limit(10),
      ),
      request(
        supabaseClient
          .from("iscae_publications")
          .select("*")
          .eq("state", "review")
          .order("detected_at")
          .limit(30),
      ),
    ]);
    const controls = node("div", "", "ops-row");
    for (const k of ["results", "schedules"])
      controls.append(
        action(
          tr("طلب فحص ", "Demander le contrôle • ") + type(k),
          async () => {
            await request(
              supabaseClient.rpc("review_publication", {
                p_key: k,
                p_action: "retry",
                p_fields: {},
              }),
            );
            document.getElementById("op-status").textContent = tr(
              "في الانتظار حتى تشغيل المهمة التالية.",
              "En attente du prochain passage.",
            );
          },
          "light",
        ),
      );
    p.append(controls, node("h3", tr("آخر الفحوص", "Derniers contrôles")));
    if (!runs.length)
      p.append(node("p", tr("لم تُسجل أي عملية بعد.", "Aucun passage enregistré.")));
    const states = {
      ok: tr("نجح", "Terminé"),
      queued: tr("بانتظار التشغيل", "En attente"),
      error: tr("خطأ", "Erreur"),
      done: tr("اكتمل", "Traité"),
      processing: tr("قيد التشغيل", "En cours"),
    };
    runs.forEach((r) =>
      p.append(
        node(
          "p",
          new Date(r.ran_at).toLocaleString(fr() ? "fr-FR" : "ar-MR") +
            " · " +
            type(r.kind) +
            " · " +
            states[r.outcome],
        ),
      ),
    );
    p.append(node("h3", tr("بانتظار التحقق", "À vérifier") + " (" + docs.length + ")"));
    for (const d of docs) {
      const card = node("article"),
        link = node("a", tr("فتح الوثيقة الأصلية", "Ouvrir le document original") + " ↗");
      link.href = d.source_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      card.append(node("b", type(d.kind) + " · " + d.pages + tr(" صفحة", " pages")), link);
      const fields = {},
        grid = node("div", "", "ops-grid");
      const choices = {
        academic_year: null,
        level: ["L1", "L2", "L3", "M1", "M2"],
        track: [
          "BA",
          "FC",
          "TCM",
          "IG",
          "GRH",
          "SAE",
          "RT",
          "DI",
          "FC-FP",
          "IG-FP",
          "M-FC",
          "M-MPIAG",
        ],
        semester: ["S1", "S2", "S3", "S4", "S5", "S6"],
      };
      for (const [key, opts] of Object.entries(choices)) {
        const label = node(
          "label",
          {
            academic_year: tr("السنة", "Année"),
            level: tr("المستوى", "Niveau"),
            track: tr("التخصص", "Filière"),
            semester: tr("الفصل", "Semestre"),
          }[key],
        );
        const input = node(opts ? "select" : "input");
        input.dir = "ltr";
        if (opts) {
          input.add(new Option("—", ""));
          for (const opt of opts) input.add(new Option(opt, opt));
        } else input.placeholder = "2026-2027";
        input.value = d[key] || "";
        fields[key] = input;
        label.append(input);
        grid.append(label);
      }
      const buttons = node("div", "", "ops-row");
      async function decide(decision) {
        const values = Object.fromEntries(
          Object.entries(fields).map(([k, input]) => [k, input.value.trim()]),
        );
        if (
          !confirm(tr("تأكيد القرار بعد قراءة الأصل؟", "Confirmer après lecture de l’original ?"))
        )
          return;
        await request(
          supabaseClient.rpc("review_publication", {
            p_action: decision,
            p_key: d.digest,
            p_fields: values,
          }),
        );
        await monitor();
      }
      if (d.kind === "schedules")
        buttons.append(
          action(
            tr("جدول مجمّع", "Planning commun"),
            () => {
              for (const k of ["level", "track", "semester"]) {
                if (![...fields[k].options].some((o) => o.value === "ALL"))
                  fields[k].add(new Option(tr("الكل", "Tous"), "ALL"));
                fields[k].value = "ALL";
              }
            },
            "light",
          ),
        );
      if (hasPermission(d.kind === "results" ? "manage_results" : "manage_schedules")) {
        buttons.append(
          action(tr("اعتماد ونشر", "Valider et publier"), () => decide("approve")),
          action(tr("رفض", "Rejeter"), () => decide("reject"), "danger"),
        );
      }
      card.append(grid, buttons);
      p.append(card);
    }
  }
  const render = (page) =>
    ({ permissions: rights, audit: history, monitor })[page]().catch(message);
  return { render };
})();
