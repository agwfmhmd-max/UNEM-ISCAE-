// Register before the first async role refresh. Both permission editors use this catalogue.
ADMIN_PERMISSIONS.push(
  ["manage_feedback", "قراءة ملاحظات الطلاب ومشاكلهم وصورهم المرفقة والرد عليهم"],
  ["view_student_logins", "عرض صفحة إحصائيات الدخول وسجل الطلاب بالأسماء"],
  ["manage_room_scopes", "تعيين مشرفي غرف المجتمع وسحب الإشراف"],
  ["manage_footer", "تغيير إجراء تذييل MDA"],
);

let pendingPushBinding;
async function linkStudentPush(endpoint) {
  if (!endpoint || !supabaseClient) return false;
  const student = await window.UNEM_GATE?.ready;
  const token = localStorage.getItem("unem_community_token"),
    session = localStorage.getItem("unem_student_session_id");
  if (!student?.reg || !token || !session) return false;
  if (
    pendingPushBinding?.endpoint === endpoint &&
    pendingPushBinding.session === session &&
    pendingPushBinding.token === token
  )
    return pendingPushBinding.result;
  const task = { endpoint, token, session };
  pendingPushBinding = task;
  task.result = Promise.resolve()
    .then(async () => {
      const { data, error } = await supabaseClient.rpc("portal_bind_push", {
        p_token: token,
        p_session: session,
        p_channel: "web",
        p_address: endpoint,
      });
      const linked =
        !error &&
        data === true &&
        session === localStorage.getItem("unem_student_session_id") &&
        token === localStorage.getItem("unem_community_token");
      if (linked) window.dispatchEvent(new Event("unem:push-linked"));
      return linked;
    })
    .catch(() => false)
    .finally(() => {
      if (pendingPushBinding === task) pendingPushBinding = undefined;
    });
  return task.result;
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
