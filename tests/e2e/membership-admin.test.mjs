// Only simulated accounts and HTTP responses. This never changes the live schedule.
import { newPage, read, suite } from './helpers.mjs';
export default async function run() {
  const s = suite('تحكم المشرف الرئيسي في الانتساب');
  for (const manager of [false, true]) {
    let enabled = false, edits = 0;
    const pg = await newPage({ serviceWorkers: 'block' });
    try {
      await pg.route('**/*', async route => {
        const u = new URL(route.request().url());
        if (u.origin === 'http://localhost' && u.pathname === '/membership-admin')
          return route.fulfill({ contentType: 'text/html', body: read('src/legacy/membership-admin.html') });
        if (u.href.includes('supabase-js'))
          return route.fulfill({ contentType: 'application/javascript', body:
            "window.supabase={createClient:()=>({auth:{signInWithPassword:async()=>({data:{session:{access_token:'local-test'}}})}})}" });
        if (!u.pathname.startsWith('/rest/v1/rpc/')) return route.abort();
        const rpc = u.pathname.split('/').pop();
        const json = value => route.fulfill({ json: value, headers: { 'access-control-allow-origin': '*' } });
        if (rpc === 'get_my_role') return json(manager ? 'admin' : 'user');
        if (rpc === 'get_my_supervisor_permissions') return json({ manage_cards: true, manage_platform_settings: true });
        if (rpc === 'membership_visibility_set') {
          edits++;
          enabled = route.request().postDataJSON().p_enabled;
        }
        if (rpc.startsWith('membership_visibility')) return json({ enabled, visible: enabled, admin_controlled: true });
        return json([]);
      });
      await pg.goto('http://localhost/membership-admin');
      await pg.fill('#email','test@example.invalid');
      await pg.fill('#pass','local-test');
      await pg.click('#loginBtn');
      await pg.waitForSelector('#app:not(.hidden)',{timeout:5000});
      s.eq('ظهور إعداد الانتساب حسب الدور', await pg.isVisible('#membershipControls'), manager);
      if (!manager) {
        await pg.evaluate(() => document.getElementById('saveMembershipVisibility').click());
        s.eq('لا يرسل المفوض أمر تفعيل',edits,0);
        s.check('تظل إدارة بطاقات المفوض متاحة',await pg.isVisible('#showCards'));
      } else {
        await pg.waitForSelector('#saveMembershipVisibility:enabled');
        s.eq('تحميل الحالة المحفوظة دون تفعيل',await pg.inputValue('#membershipEnabled'),'false');
        for (const choice of [true, false]) {
          await pg.selectOption('#membershipEnabled',String(choice));
          await pg.click('#saveMembershipVisibility');
          await pg.waitForSelector('#saveMembershipVisibility:enabled');
          s.eq('يُحفظ اختيار المشرف الرئيسي',enabled,choice);
        }
        s.eq('تفعيل واحد وإغلاق واحد',edits,2);
      }
      s.eq('لا أخطاء في صفحة الإدارة',pg.errors,[]);
    } finally { await pg.context().close(); }
  }
  return s.done();
}
