// Only simulated accounts and HTTP responses. This never changes the live schedule.
import { readFile } from 'node:fs/promises';
import { newPage, read, suite } from './helpers.mjs';
export default async function run() {
  const s = suite('تحكم المشرف الرئيسي في الانتساب');
  const directory=[
    {reg_no:'I90002',full_name:'=1+1',joined_at:'2025-01-01T10:01:00Z',studies:[{spec:'BA',level:'L2'},{spec:'FC',level:'L3'}]},
    {reg_no:'I90001',full_name:'طالب أول',joined_at:'2025-01-01T10:02:00Z',studies:[{spec:'BA',level:'L1'}]},
    ...Array.from({length:310},(_,i)=>({reg_no:'I'+(91000+i),full_name:'Member '+i,joined_at:'2026-01-01T00:00:00Z',studies:[{spec:'IG',level:'L3'}]}))
  ];
  for (const kind of ['rooms','upload','list','both','delegate','root']) {
    const manager=kind==='root', cards=manager||kind==='delegate';
    const upload=cards||kind==='upload'||kind==='both',list=cards||kind==='list'||kind==='both';
    const calls=[];
    let reads=0;
    let enabled = false, edits = 0;
    const pg = await newPage({ serviceWorkers: 'block' });
    try {
      await pg.route('**/*', async route => {
        const u = new URL(route.request().url());
        if (u.origin === 'http://localhost' && u.pathname === '/membership-admin')
          return route.fulfill({ contentType: 'text/html', body: read('src/legacy/membership-admin.html') });
        if (u.pathname === '/legacy/membership-pdf.js')
          return route.fulfill({contentType:'application/javascript',body:read('public/legacy/membership-pdf.js')});
        if (u.href.includes('supabase-js'))
          return route.fulfill({ contentType: 'application/javascript', body:
            "window.supabase={createClient:()=>({auth:{signInWithPassword:async()=>({data:{session:{access_token:'local-test'}}})}})}" });
        if (!u.pathname.startsWith('/rest/v1/rpc/')) return route.abort();
        const rpc = u.pathname.split('/').pop();
        calls.push(rpc);
        if(rpc==='membership_upload'){
          s.eq('الرفع بأرقام صالحة دون تكرار وللسنة الحالية',route.request().postDataJSON(),{p_regs:['I90001','I90002'],p_year:null});
          return route.fulfill({json:{matched:2,received:2},headers:{'access-control-allow-origin':'*'}});
        }
        const json = value => route.fulfill({ json: value, headers: { 'access-control-allow-origin': '*' } });
        if (rpc === 'get_my_role') return json(manager ? 'admin' : 'user');
        if (rpc === 'get_my_supervisor_permissions') return json({ manage_cards: cards, manage_community: cards||kind==='rooms', upload_memberships:kind==='upload'||kind==='both', view_memberships:kind==='list'||kind==='both' });
        if (rpc === 'membership_admin_directory') {reads++;return json(directory)}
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
      s.eq('ظهور رفع الملف حسب الصلاحية',await pg.isVisible('#cardExcel'),upload);
      s.eq('ظهور القائمة حسب الصلاحية',await pg.isVisible('#memberDirectory'),list);
      s.eq('إدارة البطاقات يدويًا لصاحب صلاحيتها',await pg.isVisible('#showCards'),cards);
      if(!cards){
        s.check('لا تحميل للطلبات أو الإحصاءات دون إذن',!calls.includes('student_membership_admin')&&!calls.includes('student_membership_stats'));
        if(upload){
          s.eq('اسم قسم الرفع',await pg.innerText('#uploadPanel h2'),'رفع قائمة المنتسبين');
          await pg.evaluate(()=>window.XLSX={read:()=>({SheetNames:['A'],Sheets:{A:{}}}),utils:{sheet_to_json:()=>[['reg'],[' i90001 '],['I90001'],['bad'],['I90002']]}});
          await pg.setInputFiles('#cardExcel',{name:'members.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('fixture')});
          await pg.waitForSelector('#importCards:enabled');
          s.check('لا رفع قبل تأكيد المعاينة',!calls.includes('membership_upload'));
          await pg.click('#importCards');
          await pg.waitForSelector('#cardExcelMsg .notice:not(.err)');
          s.check('رفع دون تغيير يدوي أو طلب بيانات إضافية',calls.includes('membership_upload')&&!calls.includes('student_membership_admin_set')&&!calls.includes('student_membership_stats'));
        }
        if(!list){
          s.eq('لا تُستدعى القائمة دون صلاحية',reads,0);
          s.eq('لا أخطاء في قسم مستقل',pg.errors,[]);
          continue;
        }
        if(kind==='both'){
          await pg.waitForSelector('#importCards:enabled');
          s.eq('تحديث القائمة بعد الرفع عند الجمع بين الصلاحيتين',reads,2);
          continue;
        }
      }
      await pg.waitForSelector('#membersBody tr');
      s.eq('تحميل القائمة مرة واحدة للمخوّل',reads,1);
      const first=()=>pg.locator('#membersBody tr:first-child td:first-child').innerText();
      s.eq('الأسبقية عند الفتح',await first(),'I90002');
      await pg.selectOption('#membersOrder','reg');
      s.eq('ترتيب رقم التسجيل',await first(),'I90001');
      await pg.selectOption('#membersLevel','L3');
      s.eq('المستوى الإضافي يدخل ضمن التصفية',await first(),'I90002');
      await pg.selectOption('#membersSpec','BA');
      s.check('تطابق التخصص والمستوى في القيد نفسه',await pg.isDisabled('#membersCsv') && !(await pg.isVisible('#membersTable')));
      await pg.selectOption('#membersSpec','FC');
      s.eq('التخصص والمستوى معًا دون تكرار',await pg.locator('#membersBody tr').count(),1);
      const csv=async()=>{
        const downloaded=pg.waitForEvent('download',{timeout:5000});
        await pg.click('#membersCsv');
        return readFile(await (await downloaded).path(),'utf8');
      };
      const pdf=async()=>{
        const downloaded=pg.waitForEvent('download',{timeout:20000});
        await pg.click('#membersPdf');
        const file=await downloaded;
        const raw=await readFile(await file.path(),'latin1');
        s.check('تنزيل ملف PDF سليم',file.suggestedFilename().endsWith('.pdf') && raw.startsWith('%PDF-') && raw.endsWith('%%EOF\n'));
        return [...raw.matchAll(/ActualText <FEFF([a-f0-9]+)>/gi)].map(m=>Buffer.from(m[1],'hex').swap16().toString('utf16le'));
      };
      await pg.selectOption('#membersColumns','2');
      const minimal=await pdf();
      s.eq('تنزيل التقرير المختصر للمطابقين فقط',minimal,['رقم التسجيل','الاسم الكامل','I90002','=1+1']);
      s.check('الملف المختصر لا يحتوي على التخصص أو المستوى',!(await csv()).includes('BA / FC'));
      await pg.selectOption('#membersColumns','4');
      const one=await csv();
      s.check('الملف يطابق الفلتر ويحمي من صيغ الجداول',one.includes("'=1+1") && !one.includes('I90001') && one.split('\r\n').length===2);
      await pg.selectOption('#membersLevel','');
      await pg.selectOption('#membersSpec','BA');
      s.eq('التخصص وحده',await pg.locator('#membersBody tr').count(),2);
      await pg.click('#membersReset');
      await pg.click('#membersNext');
      s.eq('تصفح القائمة',await first(),'I91048');
      const all=(await csv()).split('\r\n');
      s.check('تنزيل جميع الصفحات دون حد 300 مع حفظ الترتيب',all.length===313 && all[1].includes('I90001') && all[312].includes('I91309'));
      if(manager){
        const expanded=await pdf();
        const ids=expanded.filter(v=>/^I[0-9]+$/.test(v));
        s.check('تقرير متعدد الصفحات يشمل كل النتائج المرتبة',ids.length===312&&new Set(ids).size===312&&ids[0]==='I90001'&&ids[311]==='I91309');
        s.check('إدراج المستوى والتخصص دون وقت التفعيل',expanded.includes('BA / FC')&&expanded.includes('L2 / L3')&&!expanded.some(x=>x.includes('2025-')));
        await pg.selectOption('#membersColumns','5');
        s.check('إبقاء التصدير الكامل مع التوقيت',(await csv()).includes('2025-01-01 10:01:00'));
      }
      await pg.selectOption('#membersOrder','last');
      s.eq('الأحدث أولًا',await first(),'I91309');
      s.eq('التصفية محلية ولا تعيد تحميل القائمة',reads,1);
      if (!manager) {
        await pg.evaluate(() => document.getElementById('saveMembershipVisibility').click());
        s.eq('لا يرسل المفوض أمر تفعيل',edits,0);
        s.eq('صلاحية الاطلاع وحدها لا تمنح إدارة البطاقات',await pg.isVisible('#showCards'),cards);
      } else {
        await pg.waitForSelector('#saveMembershipVisibility:enabled');
        s.eq('تحميل الحالة المحفوظة دون تفعيل',await pg.inputValue('#membershipEnabled'),'false');
        for (const choice of [true, false]) {
          await pg.selectOption('#membershipEnabled',String(choice));
          await pg.click('#saveMembershipVisibility');
          await pg.waitForSelector('#saveMembershipVisibility:enabled');
          s.eq('يُحفظ اختيار المشرف الرئيسي',enabled,choice);
          s.check('رسالة الحفظ توضّح حالة الصفحة لجميع الطلاب',
            (await pg.innerText('#membershipVisibilityMsg')).includes(choice?'ظاهرة الآن':'مخفية عن جميع الطلاب'));
        }
        s.eq('تفعيل واحد وإغلاق واحد',edits,2);
      }
      s.eq('لا أخطاء في صفحة الإدارة',pg.errors,[]);
    } finally { await pg.context().close(); }
  }
  return s.done();
}
