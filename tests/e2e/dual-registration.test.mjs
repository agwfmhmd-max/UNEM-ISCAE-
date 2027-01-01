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
      window.confirm=()=>true;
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
        if(name==='student_roster_replace_admin'&&action==='begin')return {data:{upload_id:args.level}};
        if(name==='student_roster_replace_admin'&&action==='finish')return {data:{imported_students:1}};
        if(name==='student_roster_finish_levels')return {data:enrollments.map(e=>({...e,imported_students:1}))};
        return {data:null};
      }};
    });
    await pg.addScriptTag({content:read('public/legacy/app/17-students-admin.js')});
    await pg.evaluate(()=>window.renderStudentsAdmin());
    await pg.waitForSelector('#st-level-totals');
    const list=await pg.innerText('#st-list');
    s.check('عرض المستويين على بطاقة الحساب نفسها',list.includes('L2')&&list.includes('L3')&&list.includes('مستويين')&&list.split('I93250').length===2);
    s.check('فصل إجمالي الطلاب عن عدد المستويات',(await pg.innerText('#st-stats')).includes('يشمل المستوى الثاني'));
    const choose=()=>pg.setInputFiles('#st-file',{name:'students.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('mock')});
    await choose();
    await pg.waitForSelector('#st-save');
    const details=await pg.innerText('#st-prev');
    s.check('معاينة لائحتين دون تكرار الطالب داخل المستوى',details.includes('L2 (1)')&&details.includes('L3 (1)')&&details.includes('عدد الطلاب 1'));
    await pg.click('#st-save');
    await pg.waitForSelector('#st-res .success');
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
    await pg.click('#st-owner-add');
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
