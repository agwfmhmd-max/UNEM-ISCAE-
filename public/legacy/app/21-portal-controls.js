// Register before the first async role refresh. Both permission editors use this catalogue.
ADMIN_PERMISSIONS.push(
  ["manage_feedback", "قراءة ملاحظات الطلاب ومشاكلهم وصورهم المرفقة والرد عليهم"],
  ["view_student_logins", "عرض صفحة إحصائيات الدخول وسجل الطلاب بالأسماء"],
  ["manage_room_scopes", "تعيين مشرفي غرف المجتمع وسحب الإشراف"],
  ["manage_footer", "تغيير إجراء تذييل MDA"],
);

let linkingEndpoint;
async function linkStudentPush(endpoint) {
  try {
    if (!endpoint || !supabaseClient || linkingEndpoint === endpoint) return;
    const student = await window.UNEM_GATE?.ready;
    const token = localStorage.getItem("unem_community_token"),
      session = localStorage.getItem("unem_student_session_id");
    if (!student?.reg || !token || !session) return;
    if (linkingEndpoint === endpoint) return;
    linkingEndpoint = endpoint;
    const result = await supabaseClient.rpc("portal_bind_push", {
      p_token: token,
      p_session: session,
      p_channel: "web",
      p_address: endpoint,
    });
    if (result.error || result.data !== true) linkingEndpoint = undefined;
  } catch {
    linkingEndpoint = undefined;
    /* The next sign-in or subscription renewal will retry. */
  }
}
window.addEventListener(
  "load",
  async () => {
    try {
      if (
        window.Notification?.permission !== "granted" ||
        localStorage.getItem("unem_push_enabled") === "0" ||
        !navigator.serviceWorker ||
        !localStorage.getItem("unem_student")
      )
        return;
      const registration = await navigator.serviceWorker.getRegistration("/");
      const existing = await registration?.pushManager?.getSubscription();
      if (existing) await linkStudentPush(existing.endpoint);
    } catch {}
  },
  { once: true },
);
