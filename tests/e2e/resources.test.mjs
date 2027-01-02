// Deterministic simulation, no traffic to the live site.
import { runInNewContext } from 'node:vm';
import { read, suite } from './helpers.mjs';

export default async function run() {
  const s=suite('استهلاك الموارد وخصوصية التخزين المؤقت');
  const handlers={}, cache=new Map(), counts=new Map(), origin='https://test.invalid';
  const self={location:{origin},addEventListener:(key,cb)=>handlers[key]=cb};
  const caches={
    match:async req=>cache.get(req.url),
    open:async()=>({put:async(req,res)=>cache.set(req.url,res)})
  };
  const fetch=async req=>{
    counts.set(req.url,(counts.get(req.url)||0)+1);
    const headers=new Headers({'cache-control':req.url.includes('v=99')?'private, no-store':'public, max-age=0'});
    const response={ok:true,type:'basic',headers,clone:()=>response};
    return response;
  };
  runInNewContext(read('public/sw.js'),{self,caches,fetch,URL});
  const request=async(path,auth=false)=>{
    const req=new Request(origin+path,auth?{headers:{authorization:'Bearer fixture'}}:{});
    let result=null;
    handlers.fetch({request:req,respondWith:r=>{result=r}});
    return await result;
  };
  for(const path of ['/api/student','/api/feedback','/api/student-photo','/admin-feedback','/admin-logins'])
    s.eq('لا يعترض مخزن المتصفح '+path,await request(path),null);
  for(const path of ['/unem-gate.js?v=60','/legacy/unem-membership-card-template.png?v=2','/legacy/app/test.js?v=9285da251a']){
    for(let i=0;i<4;i++)await request(path);
    s.eq('جلب الملف العام مرة واحدة '+path,counts.get(origin+path),1);
    s.eq('لا يعاد استخدام الملف في طلب مصادق عليه',await request(path,true),null);
  }
  await request('/unem-gate.js?v=61');
  s.eq('الإصدار الجديد يُحمّل فوراً',counts.get(origin+'/unem-gate.js?v=61'),1);
  await request('/student.js?v=99');await request('/student.js?v=99');
  s.eq('يحترم منع التخزين المؤقت',counts.get(origin+'/student.js?v=99'),2);

  const values=new Map(),localStorage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  let now=2000000,updates=0;
  function boot(){
    const events={};
    const reg={active:{},update:async()=>updates++,addEventListener(){}};
    const navigator={onLine:true,serviceWorker:{register:async()=>reg,addEventListener(){}}};
    const document={hidden:false,getElementById:()=>({addEventListener(){}}),addEventListener:(k,fn)=>events[k]=fn};
    const window={addEventListener:(k,fn)=>events[k]=fn};
    runInNewContext(read('public/legacy/app/05-service-worker-register.js'),{
      navigator,window,document,localStorage,Date:{now:()=>now},setInterval:fn=>events.timer=fn,console
    });
    events.load();
    return {events,document};
  }
  const a=boot(),b=boot();
  await new Promise(resolve=>setImmediate(resolve));
  for(let i=0;i<10;i++){a.events.focus();b.events.visibilitychange()}
  s.eq('تجميع فحوص التحديث بين النوافذ',updates,1);
  now+=900001;
  a.document.hidden=true;
  a.events.timer();
  s.eq('تجنّب الفحص في الخلفية',updates,1);
  b.events.focus();b.events.visibilitychange();
  s.eq('استئناف الفحص عند العودة',updates,2);
  return s.done();
}
