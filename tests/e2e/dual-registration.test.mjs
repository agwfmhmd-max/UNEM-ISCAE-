import {newPage, read, suite} from './helpers.mjs';

export default async function run(){
  const s=suite('تسجيل الطالب في مستويين');
  const pg=await newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
  pg.setDefaultTimeout(8500);
  try{
    await pg.route('**/*',r=>{
      const path=new URL(r.request().url()).pathname;
      if(path==='/')return r.fulfill({contentType:'text/html',body:'<main id="admin-dashboard-page-content"></main>'});
      if(['/student-owner.js','/voice-common.js'].includes(path))
        return r.fulfill({contentType:'application/javascript',body:read('public'+path)});
      return r.abort();
    });
    await pg.goto('http://localhost/');
    await pg.evaluate(()=>{
      window.isAdmin=()=>true;
      window.hasPermission=()=>true;
      window.confirm=message=>{window.confirmation=message;return true};
      window.captured=[];
      window.table=[['Nom','Matricule','Niveau','Filière'],['Test Student','I93250','L2','BA'],
        ['Test Student','i93250','L2','BA'],['Test Student','I93250','L3','BA']];
      window.XLSX={read:()=>({SheetNames:['Sheet1'],Sheets:{Sheet1:{}}}),utils:{sheet_to_json:()=>window.table}};
      const enrollments=[{spec:'BA',level:'L3'},{spec:'BA',level:'L2'}];
      window.supabaseClient={rpc:async(name,{p_action:action,p_args:args,p_uploads:uploads}={})=>{
        window.captured.push({name,action,args,uploads});
        if(name==='student_admin'&&action==='stats')return {data:{accounts:{},roster:[],level_totals:{students:1,dual:1,by_level:[{key:'L2',count:1},{key:'L3',count:1}]}}};
        if(name==='student_admin'&&action==='list')return {data:[{reg_no:'I93250',full_name:'Test Student',status:'approved',spec:'BA',level:'L3',enrollments}]};
        if(name==='student_owner'&&action==='create')return {data:{ok:true,merged_level:true,enrollments}};
        if(window.issues&&(name==='student_roster_finish_levels'||action==='finish'&&args.report_conflicts))
          return {data:{error:'roster_identity_conflict',issues:window.issues}};
        if(name==='student_roster_replace_admin'&&action==='begin')return {data:{upload_id:args.level,mode:window.legacyServer?undefined:'append'}};
        if(name==='student_roster_replace_admin'&&action==='finish')return {data:{added_students:0,existing_students:1}};
        if(name==='student_roster_finish_levels')return {data:enrollments.map(e=>({...e,added_students:1,existing_students:0}))};
        return {data:null};
      }};
    });
    await pg.addScriptTag({content:read('public/legacy/app/17-students-admin.js')});
    await pg.evaluate(()=>window.renderStudentsAdmin());
    await pg.waitForSelector('#st-level-totals');
    const list=await pg.innerText('#st-list');
    s.check('عرض المستويين على بطاقة الحساب نفسها',list.includes('L2')&&list.includes('L3')&&list.includes('مستويين')&&list.split('I93250').length===2);
    s.check('فصل إجمالي الطلاب عن عدد المستويات',(await pg.innerText('#st-stats')).includes('يشمل المستوى الثاني'));
    for(const track of ['RT','DI']){
      await pg.selectOption('#st-spec',track);
      s.eq('مستويات رفع اللائحة في '+track,await pg.locator('#st-level option').evaluateAll(
        options=>options.map(o=>o.value).filter(v=>/^[LM]/.test(v))),track==='DI'?['L1','L2','L3']:['L2','L3']);
    }
    await pg.selectOption('#st-level','L3');
    await pg.selectOption('#st-spec','RT');
    s.eq('اختيار تخصص RT بعد المستوى يحفظ L3',await pg.inputValue('#st-level'),'L3');
    await pg.selectOption('#st-spec','BA');
    const choose=()=>pg.setInputFiles('#st-file',{name:'students.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('mock')});
    await choose();
    await pg.waitForSelector('#st-save');
    const details=await pg.innerText('#st-prev');
    s.check('معاينة لائحتين دون تكرار الطالب داخل المستوى',details.includes('L2 (1)')&&details.includes('L3 (1)')&&details.includes('عدد الطلاب في الملف 1'));
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .success');
    s.check('المعاينة والتأكيد يوضّحان بقاء اللائحة',details.includes('سيبقى جميع الطلاب')&&(await pg.evaluate(()=>window.confirmation)).includes('دون حذف'));
    s.check('الملخص يوضح ما أضيف إلى كل مستوى',(await pg.innerText('#st-res')).split('أُضيف إلى اللائحة 1').length===3);
    const calls=await pg.evaluate(()=>window.captured);
    s.eq('دفعتان مستقلتان لنفس رقم التسجيل',calls.filter(r=>r.action==='chunk').map(r=>[r.args.upload_id,r.args.rows.length,r.args.rows[0].r]),[['L2',1,'I93250'],['L3',1,'I93250']]);
    s.eq('تأكيد المستويين في عملية واحدة',calls.find(r=>r.name==='student_roster_finish_levels')?.uploads,['L2','L3']);
    await pg.evaluate(()=>{window.table=[['Nom','Matricule'],['Test Student','I93250']];window.captured=[]});
    await pg.selectOption('#st-level','L1');
    await choose();
    await pg.waitForSelector('#st-save:enabled');
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .success');
    s.eq('بقاء الرفع التقليدي بلائحة واحدة',await pg.evaluate(()=>window.captured.filter(r=>r.action==='finish').map(r=>r.args.upload_id)),['L1']);
    const summary=await pg.innerText('#st-res');
    s.check('إعادة الرفع تعرض عدد المسجلين مسبقًا',summary.includes('أُضيف إلى اللائحة 0')&&summary.includes('مسجّلون سابقًا في اللائحة 1'));
    await pg.evaluate(()=>{window.issues=[
      {reg:'I93250',name_conflict:true,entries:[
        {source:'upload',name:'<b>New name</b>',spec:'BA',level:'L1'},
        {source:'roster',name:'Roster Student',spec:'BA',level:'L2'},
        {source:'account',name:'Account Student',spec:'BA',level:'L2'}]},
      {reg:'I93251',level_conflict:true,entries:[
        {source:'upload',name:'One Student',spec:'BA',level:'L1'},
        {source:'roster',name:'One Student',spec:'FC',level:'L1'}]}
    ]});
    await choose();
    await pg.waitForSelector('#st-save:enabled');
    await pg.click('#st-save');
    await pg.waitForSelector('#st-roster-conflicts');
    const issues=await pg.innerText('#st-roster-conflicts');
    s.check('تظهر كل الأرقام والأسماء ومصادرها وتخصصا المستوى نفسه',
      ['I93250','I93251','Roster Student','Account Student','<b>New name</b>','الملف المرفوع','اللائحة المحفوظة','حساب الطالب','BA · L1','FC · L1','لم تُحفظ أي تغييرات'].every(v=>issues.includes(v)));
    s.eq('التعارضات نصوص آمنة ولا تظهر رسالة نجاح',await pg.locator('#st-roster-conflicts b,#st-res .success').count(),0);
    await pg.waitForSelector('#st-save:enabled');
    await pg.evaluate(()=>{window.table=[['Nom','Matricule','Niveau','Filière'],['A Student','I93250','L2','BA'],['Other Name','I93250','L3','BA']];window.captured=[]});
    await choose();
    await pg.waitForSelector('#st-save:enabled');
    await pg.click('#st-save');
    await pg.waitForSelector('#st-roster-conflicts');
    await pg.waitForSelector('#st-save:enabled');
    s.eq('الإبلاغ عند تعدد اللوائح وإلغاء الدفعتين',await pg.evaluate(()=>window.captured.filter(c=>c.action==='abort').length),2);
    await pg.evaluate(()=>{window.table=[['Nom','Matricule'],['Test Student','I93250']];window.issues=null;window.legacyServer=true;window.captured=[]});
    await choose();
    await pg.waitForSelector('#st-save:enabled');
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .error');
    s.eq('يتوقف الرفع قبل إرسال الصفوف إذا كانت القاعدة تستبدل اللائحة',await pg.evaluate(()=>window.captured.filter(r=>r.name==='student_roster_replace_admin').map(r=>r.action)),['begin','abort']);
    await pg.evaluate(()=>{window.legacyServer=false;window.table=[['Nom','Matricule','Niveau','Filière'],['Student One','I93601','L2','DI']];window.captured=[]});
    await pg.selectOption('#st-spec','DI');
    await pg.selectOption('#st-level','L3');
    await choose();
    await pg.waitForSelector('#st-save:enabled');
    s.eq('لا يعيد عنوان اللائحة اختيار المشرف من L3 إلى L2',await pg.inputValue('#st-level'),'L3');
    s.check('المعاينة تبيّن تعارض الملف مع الاختيار',(await pg.innerText('#st-prev')).includes('يختلف'));
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .success');
    s.eq('المستوى المعروض يطابق المرسل للحفظ',await pg.evaluate(()=>window.captured.filter(c=>c.action==='begin').map(c=>c.args.level)),['L3']);
    await pg.evaluate(()=>{window.table=[['Nom','Matricule','Niveau','Filière'],['Student One','I93601','L1','DI'],['Student Two','I93602','L2','DI']];window.captured=[]});
    await choose();
    const diTarget=(level)=>pg.locator('[data-st-source="DI|'+level+'"]');
    await diTarget('L1').waitFor();
    s.eq('تحفظ المعاينة مستوى DI L1 دون نقله',await diTarget('L1').inputValue(),'L1');
    s.eq('تحفظ المعاينة مستوى DI L2 دون نقله',await diTarget('L2').inputValue(),'L2');
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .success');
    s.eq('يحفظ الرفع مستويات DI الأصلية',await pg.evaluate(()=>window.captured.filter(c=>c.action==='chunk').map(c=>[c.args.upload_id,c.args.rows[0].r])),[['L1','I93601'],['L2','I93602']]);
    await pg.evaluate(()=>{window.table=[['Nom','Matricule','Niveau','Filière'],['Student One','I93601','L1','DI']];window.captured=[]});
    await choose();
    await pg.waitForSelector('#st-save:enabled');
    s.eq('لائحة DI L1 منفردة',await pg.inputValue('#st-level'),'L1');
    await pg.evaluate(()=>{window.table=[['Nom','Matricule','Niveau','Filière'],['Student One','I93601','L1','RT'],['Student Two','I93602','L2','RT']];window.captured=[]});
    await choose();
    const target=(level)=>pg.locator('[data-st-source="RT|'+level+'"]');
    await target('L1').waitFor();
    s.check('يتوقف الحفظ حتى تحديد المستويات الحالية',!(await pg.locator('#st-save').count()));
    await target('L1').selectOption('L2');
    s.eq('تأكيد مستقل لكل مجموعة',await target('L2').inputValue(),'');
    await target('L2').selectOption('L3');
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .success');
    s.eq('تُحفظ المجموعتان في L2 وL3 كما حدد المشرف',await pg.evaluate(()=>window.captured.filter(c=>c.action==='chunk').map(c=>[c.args.upload_id,c.args.rows[0].r])),[['L2','I93601'],['L3','I93602']]);
    await pg.click('#st-owner-add');
    const pair=pg.locator('#st-owner .st-pair').first().locator('select');
    for(const track of ['RT','DI']){
      await pair.first().selectOption(track);
      s.eq('مستويات الإضافة اليدوية في '+track,await pair.nth(1).locator('option').evaluateAll(
        options=>options.map(o=>o.value)),track==='DI'?['L1','L2','L3']:['L2','L3']);
    }
    await pair.nth(1).selectOption('L3');
    await pair.first().selectOption('RT');
    s.eq('الإضافة الفردية تحفظ المستوى الثالث',await pair.nth(1).inputValue(),'L3');
    await pg.check('#st-owner input[type=checkbox]');
    s.eq('التسجيل الثانوي يقترح المستوى الآخر',await pg.locator('#st-owner .st-pair').nth(1).locator('select').nth(1).inputValue(),'L2');
    await pg.uncheck('#st-owner input[type=checkbox]');
    await pair.first().selectOption('BA');
    await pg.fill('#st-owner input[name=studentName]','Test Student');
    await pg.fill('#st-owner input[name=registration]','I93250');
    await pg.selectOption('#st-owner .st-pair:first-of-type select:last-child >> nth=1','L2');
    await pg.click('#st-owner button[type=submit]');
    await pg.waitForSelector('#st-merge-info');
    s.check('تأكيد ربط المستوى اليدوي بالحساب الموجود',(await pg.innerText('#st-merge-info')).includes('L2'));
    s.eq('لا أخطاء في الواجهة',pg.errors,[]);
  }finally{await pg.context().close()}
  return s.done();
}
