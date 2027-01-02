
/* UNEM ISCAE — إدارة تسجيلات الطلاب (لائحة Excel + موافقة/رفض الحسابات) — للمشرف الرئيسي. Developer: MDA */
(function(){'use strict';
var SPECS=[['BA','BA'],['FC','FC'],['TCM','TCM'],['GRH','GRH'],['SAE','SAE'],['IG','IG'],['RT','RT'],['DI','DI'],['MASTER_FC','Master FC'],['MASTER_IG','Master IG']];
var SL={};SPECS.forEach(function(s){SL[s[0]]=s[1]});
var st={parsed:null,status:'',q:'',timer:null};
function h(s){return typeof escapeHtml==='function'?escapeHtml(s):String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function reviewTrack(spec){return spec==='RT'||spec==='DI'}
function lvls(spec){return spec==='RT'?['L2','L3']:/^MASTER_/.test(spec)?['M1','M2']:['L1','L2','L3']}
function specOpts(sel){return SPECS.map(function(s){return '<option value="'+s[0]+'"'+(s[0]===sel?' selected':'')+'>'+h(s[1])+'</option>'}).join('')}
function lvlOptsImport(spec,sel){return lvlOpts(spec,sel)+'<option value="S"'+(sel==='S'?' selected':'')+'>🎓 Sortants (خريجون)</option>'}
function lvlOpts(spec,sel){var l=lvls(spec);return l.map(function(x){return '<option'+(x===sel?' selected':'')+'>'+x+'</option>'}).join('')}
function rpc(a,args){if(!supabaseClient)return Promise.reject(new Error('offline'));return supabaseClient.rpc('student_admin',{p_action:a,p_args:args||{}}).then(function(r){if(r.error)throw r.error;return r.data})}
function rosterUploadRpc(a,args){if(!supabaseClient)return Promise.reject(new Error('offline'));return supabaseClient.rpc('student_roster_replace_admin',{p_action:a,p_args:args||{}}).then(function(r){if(r.error)throw r.error;return r.data})}
function sessionRpc(a,args){if(!supabaseClient)return Promise.reject(new Error('offline'));return supabaseClient.rpc('student_session_admin',{p_action:a,p_args:args||{}}).then(function(r){if(r.error)throw r.error;return r.data})}
function deviceRpc(a,args){if(!supabaseClient)return Promise.reject(new Error('offline'));return supabaseClient.rpc('student_device_admin',{p_action:a,p_args:args||{}}).then(function(r){if(r.error)throw r.error;return r.data})}
function errMsg(e){var m=String((e&&e.message)||e);if(/bad_level|rt_di_student_levels/.test(m))return 'تحقق من المستوى. تتوفر في DI المستويات L1 وL2 وL3، وفي RT المستويان L2 وL3 فقط.';if(/roster_identity_conflict|duplicate_name_conflict/.test(m))return 'يوجد رقم تسجيل مرتبط باسمين مختلفين. راجع اللوائح ثم أعد المحاولة. لم تُحفظ أي تغييرات.';if(/roster_level_conflict/.test(m))return 'لا يمكن تسجيل الطالب في تخصصين في المستوى نفسه.';if(/expired_academic_year|incomplete_upload/.test(m))return 'لم يكتمل رفع اللوائح للسنة الحالية. أعد رفعها.';if(/student_admin|student_roster_replace_admin|student_session_admin|schema cache|PGRST202/.test(m))return 'يلزم تحديث دوال تسجيل الطلاب في Supabase قبل المتابعة.';if(/forbidden/.test(m))return 'ليست لديك الصلاحية الممنوحة لهذه العملية.';if(/bad_reg_format/.test(m))return 'يوجد رقم تسجيل غير صالح في اللائحة؛ يجب أن يكون بالشكل Ixxxxx (حرف I وخمسة أرقام).';return m}
function $(id){return document.getElementById(id)}
function fmt(d){try{return new Date(d).toLocaleString('ar',{dateStyle:'short',timeStyle:'short'})}catch(e){return ''}}
function canManageStudentRecords(){return typeof hasPermission==='function'&&hasPermission('manage_students')}
function canManagePlatformSettings(){return typeof hasPermission==='function'&&(hasPermission('manage_platform_settings')||hasPermission('manage_registrations'))}
function stBars(items,title,color){items=items||[];var max=items.reduce(function(m,x){return Math.max(m,Number(x.count)||0)},0);return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var n=Number(x.count)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 34px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+(max?Math.round(n*100/max):0)+'%;height:100%;background:'+color+';border-radius:99px"></i></span><b style="color:#0f5132;text-align:left">'+n+'</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}
function stCoverageBars(items,title){items=items||[];return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var rate=Number(x.rate)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 76px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+Math.min(100,Math.max(0,rate))+'%;height:100%;background:#7c3aed;border-radius:99px"></i></span><b style="color:#5b21b6;text-align:left">'+rate.toFixed(2)+'% ('+Number(x.members||0)+'/'+Number(x.total||0)+')</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}

function stBars(items,title,color){items=items||[];var max=items.reduce(function(m,x){return Math.max(m,Number(x.count)||0)},0);return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var n=Number(x.count)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 34px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+(max?Math.round(n*100/max):0)+'%;height:100%;background:'+color+';border-radius:99px"></i></span><b style="color:#0f5132;text-align:left">'+n+'</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}
function stCoverageBars(items,title){items=items||[];return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var rate=Number(x.rate)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 76px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+Math.min(100,Math.max(0,rate))+'%;height:100%;background:#7c3aed;border-radius:99px"></i></span><b style="color:#5b21b6;text-align:left">'+rate.toFixed(2)+'% ('+Number(x.members||0)+'/'+Number(x.total||0)+')</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}

function stBars(items,title,color){items=items||[];var max=items.reduce(function(m,x){return Math.max(m,Number(x.count)||0)},0);return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var n=Number(x.count)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 34px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+(max?Math.round(n*100/max):0)+'%;height:100%;background:'+color+';border-radius:99px"></i></span><b style="color:#0f5132;text-align:left">'+n+'</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}
function stCoverageBars(items,title){items=items||[];return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var rate=Number(x.rate)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 76px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+Math.min(100,Math.max(0,rate))+'%;height:100%;background:#7c3aed;border-radius:99px"></i></span><b style="color:#5b21b6;text-align:left">'+rate.toFixed(2)+'% ('+Number(x.members||0)+'/'+Number(x.total||0)+')</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}

function stBars(items,title,color){items=items||[];var max=items.reduce(function(m,x){return Math.max(m,Number(x.count)||0)},0);return '<div style="border:1px solid #dbe7df;border-radius:14px;padding:12px"><b>'+h(title)+'</b>'+(items.length?items.map(function(x){var n=Number(x.count)||0;return '<div style="display:grid;grid-template-columns:105px 1fr 34px;align-items:center;gap:7px;margin:9px 0;font-size:.82rem"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800" title="'+h(x.key)+'">'+h(x.key)+'</span><span style="height:14px;background:#e2e8f0;border-radius:99px;overflow:hidden"><i style="display:block;width:'+(max?Math.round(n*100/max):0)+'%;height:100%;background:'+color+';border-radius:99px"></i></span><b style="color:#0f5132;text-align:left">'+n+'</b></div>'}).join(''):'<small style="display:block;color:#64748b;margin-top:8px">لا توجد بيانات.</small>')+'</div>'}


window.renderStudentsAdmin=async function(){
  var c=$('admin-dashboard-page-content');if(!c)return;
  st.parsed=null;st.manualSpec=st.manualLevel="";
  var canManage=canManageStudentRecords();
  c.innerHTML=(canManage?'<div class="admin-page-box" id="st-import"><h3>📥 رفع لائحة الطلاب (Excel أو PDF)</h3>'+
  '<p>اختر التخصص والمستوى ثم ارفع ملف Excel أو PDF يحتوي على عمودين: <b>اسم الطالب</b> و<b>رقم التسجيل</b>. يمكنك رفع عدة ملفات PDF دفعة واحدة (مثل لوائح المجموعات الرسمية)، ويُحدَّد التخصص والمستوى تلقائياً إن ذُكرا في رأس الملف. السنة الدراسية تبدأ تلقائياً في 1 سبتمبر: يرتقي كل الطلاب مستوى واحداً مع كل سنة جديدة حتى يصبحوا خريجين في غرفة دفعتهم (UNEM ISCAE Sortants Promo N). <b>يضيف الرفع التسجيلات الجديدة فقط.</b> يبقى كل طالب مسجّلًا حتى لو لم يرد اسمه في الملف الجديد. يمكنك رفع الملف نفسه مجددًا دون تكرار التسجيل. إذا ارتبط رقم واحد بأسماء مختلفة أو بتخصصين في المستوى نفسه، تظهر التفاصيل للمراجعة قبل حفظ أي تغيير. عند تكرار رقم التسجيل والاسم في مستوى آخر يُضاف المستوى إلى الحساب نفسه. يُحتسب الطالب مرة في كل مستوى ومرة واحدة في الإجمالي، وتظهر له غرف كل مستوى وجدوله. لرفع مستويين في ملف Excel واحد أضف عمود «المستوى» (L1، L2، L3، M1 أو M2)، ويمكنك إضافة عمود «التخصص» برمزه. لتسجيل الخريجين اختر «Sortants» ثم رقم الدفعة. الطالب الموجود في اللائحة يدخل مباشرة، وغير الموجود يظهر كحساب جديد للمراجعة.</p>'+
  '<div class="wa-admin-row" style="grid-template-columns:1fr"><div style="display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">'+
  '<select id="st-spec" onchange="stSpecChange()">'+specOpts('BA')+'</select><select id="st-level" onchange="stLevelChange(true)">'+lvlOptsImport('BA','L1')+'</select><input id="st-promo" type="number" min="1" max="99" placeholder="رقم الدفعة Promo" style="display:none">'+
  '<input id="st-file" type="file" multiple accept=".xlsx,.xls,.csv,.pdf,application/pdf" onchange="stFile(this)"></div><div id="st-prev" style="margin-top:10px"></div></div></div>':'')+
  '<div class="admin-page-box" style="margin-top:14px"><h3>🪪 بطاقات الانتساب الرقمية</h3><p style="color:#64748b;margin:0 0 10px">«إتاحة البطاقات» للمشرف الرئيسي أو لمشرف منحه صلاحية «إتاحة بطاقات الانتساب»: أدخل رقم تسجيل الطالب (حتى لو لم يسجل بعد) واضغط إظهار فتصبح بطاقة انتسابه متاحة ويصله إشعار، ويمكنك طباعة اللائحة مرتبة بالتاريخ والوقت أو ليوم محدد. «فحص البطاقات» للمشرفين: امسح رمز QR للبطاقة أو أدخل رقمها للتأكد من صحتها.</p><a class="wa-save" href="/card-admin" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;margin-inline-end:8px">🪪 إتاحة البطاقات</a><a class="wa-save" href="/scan-card" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;background:#0369a1">📷 فحص البطاقات</a></div>'+   '<div class="admin-page-box" style="margin-top:14px"><h3>📊 اللوائح وحالة التسجيل</h3><div id="st-stats">⏳ جاري التحميل...</div></div>'+
  (canManagePlatformSettings()?'<div class="admin-page-box" style="margin-top:14px"><h3>⚙️ إنشاء حسابات الطلاب</h3><label style="display:flex;align-items:center;gap:10px;font-weight:800"><input id="st-registration-toggle" type="checkbox" onchange="stToggleRegistration(this)"> السماح للطلاب بإنشاء حساب جديد عند عدم العثور على حساب</label><p style="color:#64748b;margin:8px 0 0">عند الإيقاف لن يظهر نموذج إنشاء الحساب، وستظهر للطالب رسالة التواصل مع المشرف.</p></div>':'')+
  '<div class="admin-page-box" style="margin-top:14px"><h3>🟢 نشاط الطلاب وسجل الدخول والخروج</h3><div id="st-session-stats">⏳ جاري التحميل...</div></div>'+
  '<div class="admin-page-box" style="margin-top:14px"><h3>🚨 بلاغات انتحال حسابات الطلاب</h3><p style="color:#64748b;margin:4px 0 12px">راجع البلاغ قبل الحظر. عند الحظر تُنهى جلسات الجهاز وتُمنع بصمته من بوابة الطلاب والمجتمع. لا يستطيع الموقع العادي قراءة IMEI الحقيقي من الهاتف.</p><div id="st-device-reports">⏳ جاري التحميل...</div><hr style="margin:16px 0;border:0;border-top:1px solid #cbd5e1"><h4>الأجهزة المحظورة</h4><div id="st-device-bans">⏳ جاري التحميل...</div></div>'+
  '<div class="admin-page-box" style="margin-top:14px"><h3>🆕 أحدث تسجيلات الطلاب</h3><p style="color:#64748b;margin:4px 0 12px">تُعرض الحسابات الأحدث أولاً، بما فيها الطلبات بانتظار الموافقة والحسابات المعتمدة. يمكن تصفية القائمة حسب الحالة أو البحث بالاسم ورقم التسجيل.</p>'+
  '<div id="st-tabs" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px"></div>'+
  '<div class="wa-admin-row" style="grid-template-columns:1fr auto"><input id="st-q" placeholder="بحث بالاسم أو رقم التسجيل" onkeydown="if(event.key===\'Enter\')stSearch()"><button class="wa-save" onclick="stSearch()">بحث</button></div>'+
  '<div id="st-list">⏳ جاري التحميل...</div></div>';
  if(typeof isAdmin==='function' && isAdmin()){
    var add=document.createElement('button');
    add.className='wa-save';add.type='button';add.id='st-owner-add';
    add.textContent='＋ إضافة طالب';add.style.marginBottom='12px';add.onclick=function(){window.stOwnerOpen(null)};
    c.prepend(add);
  }
  loadStats();loadList();loadSessions();loadDeviceReports();loadDeviceBans();loadRegistrationSetting();
};
window.stOwnerOpen=async function(id){
  if(typeof isAdmin!=='function'||!isAdmin())return;
  try{
    var editor=await import('/student-owner.js?v=2027-4');
    if(isAdmin())editor.open(supabaseClient,id,function(result){
      if(result?.merged_level){
        var note=$('st-merge-info')||document.createElement('p');note.id='st-merge-info';note.setAttribute('role','status');
        note.textContent='تم ربط المستويين بحساب الطالب نفسه. '+result.enrollments.map(x=>x.spec+' · '+x.level).join(' / ');
        $('st-owner-add')?.after(note);
      }else $('st-merge-info')?.remove();
      loadStats();loadList();loadSessions()
    },SPECS);
  }catch(e){alert('تعذّر فتح إدارة الطالب. أعد المحاولة.')}
};
window.stSpecChange=function(){
  var s=$('st-spec').value,l=$('st-level'),previous=l.value;
  l.innerHTML=lvlOptsImport(s,lvls(s).includes(previous)?previous:'');
  st.manualSpec=s;
  if(st.manualLevel!==l.value)st.manualLevel='';
  stLevelChange();
};
window.stLevelChange=function(manual){
  if(manual)st.manualLevel=$('st-level').value;
  var l=$('st-level'),p=$('st-promo');if(!l||!p)return;var on=l.value==='S';p.style.display=on?'':'none';if(on&&!p.value)p.value=st.curPromo||17;if(st.parsed&&!st.parsed.busy)previewParsed()};
window.stRowSpec=function(id){var s=$('sp-'+id).value,l=$('lv-'+id);var cur=l.value;l.innerHTML=lvlOpts(s,cur)};

/* ---------- قراءة ملف Excel ---------- */
function loadXlsx(){
  if(window.XLSX)return Promise.resolve();
  return new Promise(function(res,rej){var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';s.onload=res;s.onerror=function(){rej(new Error('تعذّر تحميل مكتبة Excel. تحقق من الإنترنت.'))};document.head.appendChild(s)});
}
var NAME_RE=/(^|\s)(nom|name|pr[ée]nom|[ée]tudiant|etudiant|student|الاسم|اسم|طالب)/i,REG_STRONG=/(inscri|matric|\breg|apog|massar|code|تسجيل)/i,REG_WEAK=/(رقم|n°|num[ée]ro|\bn\s?°)/i,LETTER=/[A-Za-z\u00C0-\u024F\u0600-\u06FF]/;
function detect(rows){
  var nc=-1,rc=-1,hr=-1;
  for(var i=0;i<Math.min(rows.length,8)&&hr<0;i++){
    var r=rows[i],strong=-1,weak=-1,name=-1;
    for(var j=0;j<r.length;j++){var v=String(r[j]||'').trim();if(!v)continue;
      if(REG_STRONG.test(v)){if(strong<0)strong=j}
      else if(NAME_RE.test(v)){if(name<0)name=j}
      else if(REG_WEAK.test(v)){weak=j}}
    var reg=strong>=0?strong:weak;
    if(name>=0&&reg>=0&&name!==reg){nc=name;rc=reg;hr=i}
  }
  if(hr<0){ // بدون عناوين: استنتاج من محتوى الأعمدة
    var sample=rows.slice(0,40),cols=0;sample.forEach(function(r){cols=Math.max(cols,r.length)});
    var best={n:-1,ns:-1,r:-1,rs:-1};
    for(var c=0;c<cols;c++){
      var words=0,dig=0,tot=0;
      sample.forEach(function(r){var v=String(r[c]||'').trim();if(!v)return;tot++;if(/\s/.test(v)&&LETTER.test(v))words++;if(!/\s/.test(v)&&/\d/.test(v)&&v.length>1)dig++});
      if(!tot)continue;
      if(words/tot>best.ns){best.ns=words/tot;best.n=c}
      if(dig/tot>best.rs||(dig/tot===best.rs&&c!==best.n&&best.r===best.n)){best.rs=dig/tot;best.r=c}
    }
    if(best.n>=0&&best.r>=0&&best.n!==best.r){nc=best.n;rc=best.r}else{nc=0;rc=1}
  }
  return{nc:nc,rc:rc,hr:hr};
}
/* ---------- قراءة ملفات PDF (لوائح الطلاب الرسمية: «رقم الطالب + الاسم») ---------- */
var pdfReadyRoster=null;
function loadPdfJsRoster(){
  if(window.pdfjsLib)return Promise.resolve();
  if(pdfReadyRoster)return pdfReadyRoster;
  pdfReadyRoster=new Promise(function(res,rej){
    var sc=document.createElement('script');
    sc.src='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    sc.onload=function(){try{window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';res()}catch(e){rej(e)}};
    sc.onerror=function(){pdfReadyRoster=null;rej(new Error('تعذّر تحميل مكتبة قراءة PDF. تحقق من الإنترنت.'))};
    document.head.appendChild(sc);
  });
  return pdfReadyRoster;
}
function parseRosterPages(pages){
  var REG=/^([A-Za-z]{0,4}\d{3,}[A-Za-z0-9\-\/]*)\s+(\S.*)$/,
      SKIP=/(iscae|institut|scolarit|liste des|ann[ée]e acad|groupe|num[ée]ro|nom et pr|^page\b|\bpage\s*\d+|الاسم|رقم)/i,
      LET=/[A-Za-zÀ-ɏ؀-ۿ]/;
  var rows=[],header=[],prev=null;
  pages.forEach(function(items){
    var lines=[];
    items.filter(function(i){return i&&String(i.str||'').trim()}).sort(function(a,b){return b.y-a.y||a.x-b.x}).forEach(function(it){
      var ln=lines[lines.length-1];
      if(ln&&Math.abs(ln.y-it.y)<=3){ln.items.push(it)}else lines.push({y:it.y,items:[it]});
    });
    prev=null;
    lines.forEach(function(ln){
      ln.items.sort(function(a,b){return a.x-b.x});
      var text=ln.items.map(function(i){return String(i.str).trim()}).join(' ').replace(/\s+/g,' ').trim();
      if(!text)return;
      var m=REG.exec(text);
      if(m&&LET.test(m[2])&&!/^(page|num[ée]ro)\b/i.test(text)){
        var reg=m[1].trim(),name=m[2].trim();
        prev={n:name,r:reg,x:ln.items.length>1?ln.items[1].x:ln.items[0].x};
        rows.push(prev);
        return;
      }
      if(rows.length===0||SKIP.test(text)){header.push(text);prev=null;return}
      /* اسم طويل التفّ على سطر ثانٍ: يبدأ عند موضع عمود الاسم نفسه */
      if(prev&&Math.abs(ln.items[0].x-prev.x)<=8&&text.length<60&&LET.test(text)&&!/\d{3,}/.test(text)){prev.n=(prev.n+' '+text).replace(/\s+/g,' ').trim();return}
      prev=null;
    });
  });
  return{rows:rows.map(function(r){return{n:r.n,r:r.r}}),header:header.join(' | ')};
}
function detectRosterScope(header){
  var out={spec:'',level:''};
  var m=/\b(L|M)\s?([1-3])\d*\s?([A-Za-z]{2,4})\b/.exec(header.toUpperCase());
  var lv=/[—–-]\s*(L[1-3]|M[12])\s+/i.exec(header);
  if(lv)out.level=lv[1].toUpperCase();else if(m)out.level=(m[1]+m[2]).toUpperCase();
  var code=m?m[3].toUpperCase():'',spec=code==='RIT'?'RT':(SL[code]?code:'');
  if(!spec){var t=header.toLowerCase();
    if(/d[ée]veloppement\s+informatique|تطوير المعلوماتية/.test(t))spec='DI';
    else if(/r[ée]seaux\b|الشبكات/.test(t))spec='RT';
    else if(/informatique de gestion/.test(t))spec='IG';else if(/banque|assurance/.test(t))spec='BA';else if(/finance et comptab|finance comptab/.test(t))spec='FC';else if(/techniques? commerc|commercialisation|marketing/.test(t))spec='TCM';else if(/ressources humaines/.test(t))spec='GRH';else if(/actuariat|statistique/.test(t))spec='SAE'}
  if(spec&&/^M/.test(out.level)&&(spec==='FC'||spec==='IG'))spec='MASTER_'+spec;
  var hint=fileScope(header);out.level=out.level||hint.level;out.spec=spec||hint.spec;return out;
}
async function readPdfRoster(f){
  await loadPdfJsRoster();
  var buf=await f.arrayBuffer(),doc=await window.pdfjsLib.getDocument({data:buf}).promise,pages=[];
  for(var i=1;i<=doc.numPages;i++){
    var pg=await doc.getPage(i),tc=await pg.getTextContent();
    pages.push(tc.items.map(function(it){return{str:it.str,x:it.transform[4],y:it.transform[5]}}));
  }
  var r={rows:[],header:''},last={};
  pages.forEach(function(items){
    var part=parseRosterPages([items]),scope=detectRosterScope(part.header);
    if(scope.level||scope.spec)last={level:scope.level||last.level,spec:scope.spec||last.spec};
    part.rows.forEach(function(row){r.rows.push({...row,level:last.level,spec:last.spec})});
    if(!r.header)r.header=part.header;
  });
  if(!r.rows.length)throw new Error('لم أجد في «'+f.name+'» أي صف (رقم تسجيل + اسم). إن كان الملف صورة ممسوحة فيلزم ملف PDF نصي أو Excel.');
  return r;
}
function sheetLevel(v){
  var s=String(v||'').toUpperCase().replace(/\s+/g,'');
  return /^(L[123]|M[12])$/.test(s)?s:'';
}
function fileScope(label){
  var value=String(label||'').toUpperCase().replace(/[_-]/g,' ');
  var level=/(?:^|\s)(L[123]|M[12])(?:\s|$)/.exec(value);
  var spec=/(?:^|\s)(BA|FC|TCM|GRH|SAE|IG|RT|RIT|DI)(?:\s|$)/.exec(value);
  var lv=level?level[1]:'',sp=spec?spec[1]:'';
  var compact=/(?:^|\s)(L[123])\d*(RIT|RT|DI)(?:\s|$)/.exec(value);
  if(compact){lv=lv||compact[1];sp=sp||compact[2]}
  if(sp==='RIT')sp='RT';
  if(/^M/.test(lv)&&/^(IG|FC)$/.test(sp))sp='MASTER_'+sp;
  return {level:lv,spec:sp};
}
async function readExcelRoster(f){
  await loadXlsx();
  var wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),out=[];
  var fromFile=fileScope(f.name.replace(/\.[^.]+$/,''));
  wb.SheetNames.forEach(function(sheet,index){
    var hint=fileScope(sheet);
    // Only treat additional sheets explicitly labelled by level as rosters.
    if(index && !hint.level)return;
    var rows=XLSX.utils.sheet_to_json(wb.Sheets[sheet],{header:1,raw:false,defval:''})
      .filter(function(r){return r.some(function(v){return String(v).trim()})});
    if(!rows.length)return;
    var d=detect(rows),header=rows[d.hr]||[];
    var lc=header.findIndex(function(v){return /^(niveau|level|المستوى|مستوى|المستوى الدراسي)$/i.test(String(v).trim())});
    var sc=header.findIndex(function(v){return /^(sp[eé]cialit[eé]|fili[eè]re|spec|التخصص|تخصص)$/i.test(String(v).trim())});
    for(var i=d.hr+1;i<rows.length;i++){
      var n=String(rows[i][d.nc]||'').replace(/\s+/g,' ').trim(),r=String(rows[i][d.rc]||'').trim().replace(/\.0+$/,'');
      if(!n||!r)continue;
      var lv=lc>=0?sheetLevel(rows[i][lc]):hint.level||fromFile.level;
      if(lc>=0&&!lv)throw Error('تحقق من المستوى في «'+f.name+'» عند رقم التسجيل '+r+' (L1، L2، L3، M1 أو M2).');
      var sp=sc>=0?String(rows[i][sc]||'').trim().toUpperCase().replace(/^MASTER[ -]/,'MASTER_'):hint.spec||fromFile.spec;
      if(sp==='RIT')sp='RT';
      if(!SL[sp])sp=detectRosterScope(sp).spec;
      if(/^M/.test(lv)&&/^(IG|FC)$/.test(sp))sp='MASTER_'+sp;
      if(sc>=0&&!SL[sp])throw Error('تحقق من رمز التخصص في «'+f.name+'» عند رقم التسجيل '+r+'.');
      out.push({n:n,r:r,spec:sp,level:lv});
    }
  });
  if(!out.length)throw Error('لم أجد صفوفاً صالحة (اسم + رقم تسجيل) في «'+f.name+'».');
  return {rows:out};
}
var fileRevision=0;
window.stFile=async function(inp){
  var files=Array.from(inp.files||[]),box=$('st-prev'),revision=++fileRevision;
  st.parsed=null;box.innerHTML='';if(!files.length)return;
  box.textContent='⏳ جارٍ قراءة الملفات…';
  try{
    var all=[],details=[];
    for(var f of files){
      var pdf=/\.pdf$/i.test(f.name)||f.type==='application/pdf';
      var data=pdf?await readPdfRoster(f):await readExcelRoster(f);
      if(revision!==fileRevision||box!==$('st-prev'))return;
      if(pdf){
        var detected=detectRosterScope(data.header),fallback=fileScope(f.name.replace(/\.pdf$/i,''));
        data.rows.forEach(function(x){x.spec=x.spec||detected.spec||fallback.spec;x.level=x.level||detected.level||fallback.level});
      }
      details.push(f.name+' ('+data.rows.length+')');
      data.rows.forEach(function(x){all.push(x)});
    }
    var levels=new Set(all.map(x=>x.level).filter(Boolean)),specs=new Set(all.map(x=>x.spec).filter(Boolean));
    var mixed=levels.size>1||specs.size>1;
    if(mixed&&all.some(x=>(levels.size>1&&!x.level)||(specs.size>1&&!x.spec)))
      throw Error('تعذّر تحديد مستوى أو تخصص بعض الصفوف. أكمل البيانات أو ارفع كل لائحة على حدة.');
    var level=$('st-level'),spec=$('st-spec'),detectedLevel=levels.size===1?[...levels][0]:'';
    if(level.value==='S'&&mixed)throw Error('ارفع لائحة الخريجين منفصلة عن قوائم المستويات.');
    var detectedSpec=specs.size===1?[...specs][0]:'';
    var p={rows:all,detail:details,multiLevel:levels.size>1,multiSpec:specs.size>1,
      detectedSpec:detectedSpec,detectedLevel:detectedLevel,targets:new Map()};
    if(level.value!=='S'){
      var keepSpec=reviewTrack(st.manualSpec)&&!p.multiSpec;
      if(detectedSpec&&!keepSpec){spec.value=detectedSpec;level.innerHTML=lvlOptsImport(spec.value,level.value)}
      var keepLevel=reviewTrack(spec.value)&&lvls(spec.value).includes(st.manualLevel);
      if(keepLevel)level.value=st.manualLevel;
      else if(!p.multiSpec&&spec.value==='RT'&&detectedLevel==='L1'){
        level.insertBefore(new Option('اختر مستوى التسجيل','',true,true),level.firstChild);
        level.value='';
      }else if(detectedLevel&&lvls(spec.value).includes(detectedLevel))level.value=detectedLevel;
      else if(detectedLevel&&!mixed)throw Error('اختر تخصصًا متوافقًا مع '+detectedLevel+' ثم أعد اختيار الملف.');
    }
    st.parsed=p;
    previewParsed();
  }catch(e){if(revision===fileRevision){st.parsed=null;box.innerHTML='<div class="status-msg error" style="display:block">'+h(errMsg(e))+'</div>'}}
};
// Mixed lists can contain the previous year's labels. Only the administrator
// may translate them to the current levels. Never shift every class by one.
function scopeReview(p){
  var selected=$('st-spec').value,level=$('st-level').value;
  if(!p.multiLevel&&!p.multiSpec){
    if(level==='S'||!reviewTrack(selected))return '';
    if((p.detectedLevel&&p.detectedLevel!==level)||(p.detectedSpec&&p.detectedSpec!==selected))
      return '<p role="status">يختلف المستوى أو التخصص في الملف <b dir="ltr">'+h(p.detectedSpec+' '+p.detectedLevel)+'</b> عن اختيارك. حدّد وجهة التسجيل من القائمتين أعلاه وراجع المعاينة قبل الحفظ.</p>';
    return '';
  }
  var sources=new Map(),oldLabels=new Set();
  p.rows.forEach(function(x){
    var sp=p.multiSpec?x.spec:selected;
    if(!reviewTrack(sp)||!x.level)return;
    var key=sp+'|'+x.level;
    if(!sources.has(key))sources.set(key,{spec:sp,level:x.level,rows:[]});
    sources.get(key).rows.push(x);
    if(sp==='RT'&&x.level==='L1')oldLabels.add(sp);
  });
  if(!sources.size)return '';
  var html='<p>راجع مستوى التسجيل لكل مجموعة قبل الحفظ. يتوفر L1 في DI، ويبدأ RT من L2.</p>';
  sources.forEach(function(g,key){
    if(!p.targets.has(key))p.targets.set(key,oldLabels.has(g.spec)||!lvls(g.spec).includes(g.level)?'':g.level);
    var target=p.targets.get(key);
    html+='<label style="display:block;margin-block:8px">في الملف <b dir="ltr">'+h(g.spec+' · '+g.level)+'</b> ('+g.rows.length+') ← التسجيل في '+
      '<select data-st-source="'+h(key)+'" onchange="stTargetChange(this)">'+
      '<option value="" disabled'+(target?'':' selected')+'>اختر المستوى</option>'+lvlOpts(g.spec,target)+'</select></label>';
  });
  return html;
}
window.stTargetChange=function(select){
  var p=st.parsed;
  if(!p||p.busy)return;
  p.targets.set(select.dataset.stSource,select.value);
  previewParsed();
};
function groupRoster(p){
  var groups=new Map(),names=new Map(),dups=0;
  p.rows.forEach(function(x){
    var spec=p.multiSpec?x.spec:$('st-spec').value,level=p.multiLevel?x.level:$('st-level').value;
    var source=spec+'|'+x.level;
    if((p.multiLevel||p.multiSpec)&&reviewTrack(spec)&&x.level)level=p.targets.get(source);
    if(reviewTrack(spec)&&!level)throw Error('اختر مستوى التسجيل لكل مجموعة قبل الحفظ.');
    if(!SL[spec]||!(lvls(spec).includes(level)||level==='S'&&!p.multiSpec&&!p.multiLevel))
      throw Error('تأكد من توافق التخصص والمستوى في كل لائحة.');
    var reg=x.r.toUpperCase().replace(/[\s.-]/g,''),key=spec+'|'+level;
    if(!groups.has(key))groups.set(key,{spec:spec,level:level,rows:[],seen:new Set()});
    var g=groups.get(key);
    if(!names.has(reg))names.set(reg,new Set());
    names.get(reg).add(level);
    var identity=reg+'|'+x.n.trim().toUpperCase();
    if(g.seen.has(identity)){dups++;return}
    g.seen.add(identity);
    g.rows.push({r:x.r,n:x.n});
  });
  return {groups:[...groups.values()],duplicates:dups,students:names.size,dual:[...names.values()].filter(set=>set.size>1).length};
}
function groupLabel(g){return SL[g.spec]+' · '+(g.level==='S'?'Sortants · Promo '+$('st-promo').value:g.level)+' ('+g.rows.length+')'}
function previewParsed(){
  var p=st.parsed,box=$('st-prev');if(!p||!box)return;
  var data,description='<div style="font-weight:800;overflow-wrap:anywhere">'+p.detail.map(h).join(' · ')+'</div>'+scopeReview(p);
  try{data=groupRoster(p)}catch(e){box.innerHTML=description+'<p role="alert">'+h(e.message)+'</p>';return}
  box.innerHTML=description+
   '<div style="margin:8px 0">عدد الطلاب في الملف '+data.students+' · في أكثر من مستوى داخل الملفات '+data.dual+' · تكرارات مطابقة مستبعدة '+data.duplicates+'</div>'+
   '<p><b>ستُضاف التسجيلات الجديدة فقط، وسيبقى جميع الطلاب المسجّلين سابقًا.</b></p>'+
   (data.groups.length>1?'<p>سيُحفظ كل مستوى في لائحته. راجع جميع اللوائح التالية قبل التأكيد.</p>':'<p>تأكد من التخصص والمستوى قبل الحفظ. يمكنك تصحيحهما من القائمتين أعلاه.</p>')+
   data.groups.map(function(g){return '<div style="font-weight:bold;padding:6px" dir="ltr">'+h(groupLabel(g))+'</div>'+
    '<div style="overflow:auto;max-height:190px"><table style="width:100%;font-size:.85rem"><tr><th>الاسم</th><th>رقم التسجيل</th></tr>'+
    g.rows.slice(0,6).map(function(r){return '<tr><td>'+h(r.n)+'</td><td dir="ltr">'+h(r.r)+'</td></tr>'}).join('')+'</table></div>'}).join('')+
   '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="wa-save" id="st-save" onclick="stSave()">✅ حفظ '+(data.groups.length>1?'اللوائح':'اللائحة')+'</button><button class="wa-save" id="st-swap" style="background:#64748b" onclick="stSwap()">⇄ تبديل العمودين</button></div>'+
   '<div id="st-res" role="status" style="margin-top:10px"></div>';
}
window.stSwap=function(){if(!st.parsed||st.parsed.busy)return;st.parsed.rows=st.parsed.rows.map(r=>({...r,n:r.r,r:r.n}));previewParsed()};
function checkRosterReply(result){
  if(!result||!result.error)return result;
  var error=new Error(result.message||result.error);
  if(Array.isArray(result.issues)&&result.issues.length)error.rosterIssues=result.issues;
  throw error;
}
function showRosterIssues(box,issues){
  function node(tag,value){
    var el=document.createElement(tag);
    if(value!=null)el.textContent=String(value);
    return el;
  }
  var panel=node('div');
  panel.className='status-msg error';
  panel.id='st-roster-conflicts';
  panel.dir='rtl';
  panel.tabIndex=-1;
  panel.style.cssText='display:block;text-align:start;white-space:normal;overflow-wrap:anywhere;line-height:1.7';
  panel.append(node('strong','لم تُحفظ أي تغييرات. عدد أرقام التسجيل المتعارضة '+issues.length),
    node('div','راجع الأسماء والتخصصات أدناه، ثم صحّح البيانات وأعد رفع الملف.'));
  var list=node('div');
  list.style.cssText='max-height:55vh;overflow:auto;margin-top:8px;overscroll-behavior:contain';
  issues.forEach(function(issue){
    var card=node('section');
    card.style.cssText='margin:0 0 8px;padding:12px;border:1px solid #fecaca;background:#fff;border-radius:12px;color:#24352e';
    var heading=node('strong','رقم التسجيل ');
    var number=node('bdi',issue.reg);
    number.dir='ltr';
    heading.append(number);
    card.append(heading);
    var reason=node('div');
    reason.style.cssText='color:#991b1b;font-weight:700';
    if(issue.name_conflict)reason.append(node('div','هذا الرقم مرتبط بأسماء مختلفة.'));
    if(issue.level_conflict)reason.append(node('div','لا يمكن تسجيل الطالب في تخصصين في المستوى نفسه.'));
    card.append(reason);
    (issue.entries||[]).forEach(function(entry){
      var line=node('div');
      line.style.cssText='padding-top:6px;margin-top:6px;border-top:1px solid #e2e8e6';
      var source=entry.source==='upload'?'الملف المرفوع':entry.source==='account'?'حساب الطالب':'اللائحة المحفوظة';
      var group=[SL[entry.spec]||entry.spec,entry.promo?'Promo '+entry.promo:entry.level].filter(Boolean).join(' · ');
      var meta=node('div',source);
      meta.style.cssText='color:#52645b;font-size:.88em';
      if(group){var scope=node('bdi',group);scope.dir='ltr';meta.append(' · ',scope)}
      var name=node('bdi',entry.name);name.dir='auto';
      line.append(meta,name);
      card.append(line);
    });
    list.append(card);
  });
  panel.append(list);
  box.replaceChildren(panel);
  panel.focus({preventScroll:true});
  panel.scrollIntoView({block:'nearest'});
}
window.stSave=async function(){
  var p=st.parsed;if(!p||p.busy)return;
  var data;
  try{data=groupRoster(p)}catch(e){previewParsed();return}
  var res=$('st-res'),promo=$('st-level').value==='S'?parseInt($('st-promo').value,10):null;
  if(data.groups.some(g=>g.level==='S')&&!(promo>0)){alert('أدخل رقم الدفعة (Promo) للخريجين.');return}
  if(!confirm('ستُضاف التسجيلات الجديدة فقط دون حذف أي طالب أو تكرار تسجيل موجود. هل تريد المتابعة؟\n'+data.groups.map(groupLabel).join('\n')))return;
  p.busy=true;
  var uploads=[],controls=['st-file','st-save','st-swap','st-spec','st-level','st-promo'].map($).concat(Array.from(document.querySelectorAll('[data-st-source]')));
  controls.forEach(el=>el.disabled=true);
  try{
    for(var g of data.groups){
      var started=await rosterUploadRpc('begin',{spec:g.spec,level:g.level,promo:g.level==='S'?promo:null,expected_rows:g.rows.length});
      if(!started||!started.upload_id)throw Error('تعذّر بدء رفع اللائحة الجديدة.');
      uploads.push(started.upload_id);
      // Refuse to submit rows to a server that still replaces a whole roster.
      if(started.mode!=='append')throw Error('لم يبدأ الحفظ. يلزم تحديث خدمة الرفع لحماية الطلاب المسجّلين سابقًا.');
      for(var i=0;i<g.rows.length;i+=400){
        res.textContent='⏳ '+groupLabel(g)+' · '+Math.min(i+400,g.rows.length)+' / '+g.rows.length;
        await rosterUploadRpc('chunk',{upload_id:started.upload_id,offset:i,rows:g.rows.slice(i,i+400)});
      }
    }
    var results;
    if(uploads.length===1){
      var result=checkRosterReply(await rosterUploadRpc('finish',{upload_id:uploads[0],report_conflicts:true}));
      results=[{...result,spec:data.groups[0].spec,level:data.groups[0].level}];
    }else{
      var reply=await supabaseClient.rpc('student_roster_finish_levels',{p_uploads:uploads});
      if(reply.error)throw reply.error;
      results=checkRosterReply(reply.data);
    }
    uploads=[];
    res.innerHTML='<div class="status-msg success" style="display:block">✅ تم الحفظ دون حذف أي طالب. عدد الطلاب في الملف دون تكرار '+data.students+
      ' · التكرارات المستبعدة داخل الملف '+(data.duplicates+results.reduce((n,x)=>n+Number(x.duplicates_ignored||0),0))+
      (results.length===1&&results[0].dual_students!=null?' · مسجّلون في أكثر من مستوى ضمن هذه اللائحة '+Number(results[0].dual_students):'')+
      results.map(x=>'<br>'+h(SL[x.spec]||x.spec)+' · '+h(x.level)+' — أُضيف إلى اللائحة '+Number(x.added_students||0)+
        ' · مسجّلون سابقًا في اللائحة '+Number(x.existing_students||0)+
        (x.protected_students?' · احتُفظ بتسجيلهم السابق لاختلاف دفعة التخرج '+Number(x.protected_students):'')+
        ' · مستويات إضافية '+Number(x.extra_levels||0)+' · اعتماد تلقائي '+Number(x.auto_approved||0)).join('')+'</div>';
    st.parsed=null;st.manualSpec=st.manualLevel='';$('st-file').value='';loadStats();loadList();
  }catch(e){
    if(e.rosterIssues)showRosterIssues(res,e.rosterIssues);
    else res.innerHTML='<div class="status-msg error" style="display:block">❌ '+h(errMsg(e))+'</div>';
    for(var id of uploads)try{await rosterUploadRpc('abort',{upload_id:id})}catch(ignore){}
  }finally{p.busy=false;controls.forEach(el=>el.disabled=false);if(!st.parsed){controls[1].disabled=true;controls[2].disabled=true}}
};

/* ---------- الإحصائيات ---------- */
async function loadStats(){
  var el=$('st-stats');if(!el)return;
  try{
    var d=await rpc('stats'),acc=d.accounts||{};st.curPromo=d.current_promo;
    var g={academic_year:d.academic_year,pending_accounts:acc.pending||0,approved_accounts:(d.roster||[]).reduce(function(n,x){return n+Number(x.n||0)},0),rejected_accounts:acc.rejected||0,active_cards:0,official_roster_total:(d.roster||[]).reduce(function(n,x){return n+Number(x.n||0)},0),official_roster_members:0,membership_rate:0,coverage_roster_total:(d.roster||[]).filter(function(x){return !x.promo&&String(x.level||'').toUpperCase()!=='S'}).reduce(function(n,x){return n+Number(x.n||0)},0),coverage_roster_members:0,coverage_rate:0,by_specialization:[],by_level:[],cards_by_specialization:[],cards_by_level:[],membership_by_specialization:[],membership_by_level:[]};
    var bs={},bl={},bsc={},blc={},bsm={},blm={};(d.roster||[]).forEach(function(x){var spec=SL[x.spec]||x.spec||'غير محدد',level=x.promo?'Sortants · Promo '+x.promo:(x.level||'غير محدد'),n=Number(x.n||0),nonSortant=!x.promo&&String(x.level||'').toUpperCase()!=='S';bs[spec]=(bs[spec]||0)+n;bl[level]=(bl[level]||0)+n;if(nonSortant){bsc[spec]=(bsc[spec]||0)+n;blc[level]=(blc[level]||0)+n;bsm[spec]=(bsm[spec]||0)+0;blm[level]=(blm[level]||0)+0}});Object.keys(bs).forEach(function(k){g.by_specialization.push({key:k,count:bs[k]});if(bsm[k]!=null)g.membership_by_specialization.push({key:k,members:bsm[k],total:bsc[k],rate:0})});Object.keys(bl).forEach(function(k){g.by_level.push({key:k,count:bl[k]});if(blm[k]!=null)g.membership_by_level.push({key:k,members:blm[k],total:blc[k],rate:0})});
    try{var sr=await supabaseClient.rpc('student_registration_stats');if(!sr.error&&sr.data)g=sr.data}catch(ignore){/* official roster charts above remain available */}
    var canManage=canManageStudentRecords();
    var totals=d.level_totals;
    var rows=(d.roster||[]).map(function(x){return '<tr><td style="padding:7px;border-top:1px solid #e2e8f0">'+h(SL[x.spec]||x.spec)+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+(x.promo?'🎓 Sortants · Promo '+h(x.promo):h(x.level))+'</td><td style="padding:7px;border-top:1px solid #e2e8f0"><b>'+x.n+'</b></td><td style="padding:7px;border-top:1px solid #e2e8f0">'+(canManage?'<button class="wa-save" style="background:#dc2626;padding:5px 10px;font-size:.78rem" onclick="stClear(\''+x.spec+'\',\''+(x.promo?'S':x.level)+'\','+(x.promo||'null')+')">حذف اللائحة</button>':'')+'</td></tr>'}).join('');
    el.innerHTML=(totals?'<div id="st-level-totals" style="margin-bottom:10px;font-weight:700">الطلاب الحاليون دون تكرار <b>'+Number(totals.students)+'</b> · المسجّلون في أكثر من مستوى <b>'+Number(totals.dual)+'</b><br><small>يُحتسب كل طالب مرة في كل مستوى يدرس فيه، ومرة واحدة في إجمالي الطلاب.</small></div>':'')+'<div style="margin-bottom:8px;color:#475569">السنة الدراسية الحالية: <b>'+h(g.academic_year||d.academic_year)+'–'+h((g.academic_year||d.academic_year)+1)+'</b> · الدفعة الحالية للخريجين: <b>Promo '+h(d.current_promo)+'</b></div><div style="margin-bottom:8px;font-weight:700">النسبة دون Sortant: اللائحة المحتسبة <b>'+Number(g.coverage_roster_total||0)+'</b> · المنتسبون منها <b>'+Number(g.coverage_roster_members||0)+'</b> · نسبة الانتساب <b>'+Number(g.coverage_rate||0).toFixed(2)+'%</b> · إجمالي البطاقات المفعّلة <b>'+Number(g.active_cards||0)+'</b></div><div style="margin-bottom:8px;font-weight:700">إجمالي اللائحة مع الخريجين <b>'+Number(g.official_roster_total||0)+'</b> · حسابات بانتظار الموافقة <b>'+Number(g.pending_accounts||acc.pending||0)+'</b> · مرفوضة <b>'+Number(g.rejected_accounts||acc.rejected||0)+'</b></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin:12px 0">'+stBars(g.by_specialization,'طلاب اللائحة حسب التخصص','#15803d')+(totals?stBars(totals.by_level,'التسجيلات حسب المستوى (يشمل المستوى الثاني)','#15803d'):'')+stBars(g.by_level,'اللائحة حسب المستوى الأساسي والدفعة','#d49b00')+stBars(g.cards_by_specialization,'البطاقات المفعّلة حسب التخصص','#0f766e')+stBars(g.cards_by_level,'البطاقات المفعّلة حسب المستوى','#b45309')+stCoverageBars(g.membership_by_specialization,'نسبة الانتساب من كل تخصص (دون Sortant)','#7c3aed')+stCoverageBars(g.membership_by_level,'نسبة الانتساب من كل مستوى (دون Sortant)','#9333ea')+'</div>'+
      (rows?'<table style="width:100%;border-collapse:collapse;font-size:.88rem"><tr style="background:#f1f5f9"><th style="padding:7px;text-align:start">التخصص</th><th style="padding:7px;text-align:start">المستوى</th><th style="padding:7px;text-align:start">طلاب المستوى الأساسي</th><th></th></tr>'+rows+'</table>':'<div style="color:#64748b">لا توجد لوائح محفوظة بعد.</div>');
    renderTabs(acc);
  }catch(e){el.innerHTML='<div class="status-msg error" style="display:block">❌ '+h(errMsg(e))+'</div>'}
}
window.stClear=async function(spec,level,promo){
  if(!confirm('حذف لائحة '+(SL[spec]||spec)+' · '+(level==='S'?'Sortants Promo '+promo:level)+' بالكامل؟ (حسابات الطلاب المعتمدة لا تُحذف)'))return;
  try{await rpc('roster_clear',{spec:spec,level:level,promo:promo});loadStats()}catch(e){alert('❌ '+errMsg(e))}
};


async function loadSessions(){
  var el=$('st-session-stats');if(!el)return;
  try{var d=await sessionRpc('list'),rows=d.sessions||[];
    var canManage=canManageStudentRecords();
    el.innerHTML='<div style="font-weight:800;margin-bottom:10px">الطلاب النشطون خلال آخر 5 دقائق: <b style="color:#15803d">'+(d.active_students||0)+'</b> · جلسات مسجلة: <b>'+rows.length+'</b></div>'+
      (rows.length?'<div style="overflow:auto;max-height:430px"><table style="width:100%;border-collapse:collapse;font-size:.8rem"><thead><tr style="background:#f1f5f9"><th style="padding:7px;text-align:start">الطالب</th><th style="padding:7px;text-align:start">رقم التسجيل</th><th style="padding:7px;text-align:start">التخصص · المستوى</th><th style="padding:7px;text-align:start">الجهاز</th><th style="padding:7px;text-align:start">وقت الدخول</th><th style="padding:7px;text-align:start">وقت الخروج</th><th style="padding:7px;text-align:start">آخر نشاط</th><th></th></tr></thead><tbody>'+rows.map(function(x){var active=!x.logout_at&&Date.now()-new Date(x.last_seen).getTime()<300000;return '<tr><td style="padding:7px;border-top:1px solid #e2e8f0">'+h(x.full_name)+'</td><td dir="ltr" style="padding:7px;border-top:1px solid #e2e8f0">'+h(x.reg_no)+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+h(SL[x.spec]||x.spec||'')+' · '+h(x.level||'')+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+(x.device_type==='phone'?'هاتف':'كمبيوتر')+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+h(fmt(x.login_at))+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+(active?'<b style="color:#15803d">نشط الآن</b>':h(fmt(x.logout_at||x.last_seen)))+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+h(fmt(x.last_seen))+'</td><td style="padding:7px;border-top:1px solid #e2e8f0">'+(canManage&&!x.logout_at?'<button class="wa-save" style="background:#dc2626;padding:5px 8px;font-size:.75rem" onclick="stEndSession(\''+h(x.session_id)+'\')">إنهاء الجلسة</button>':'')+'</td></tr>'}).join('')+'</tbody></table></div>':'<div style="color:#64748b">لا توجد جلسات مسجلة بعد.</div>');
  }catch(e){el.innerHTML='<div class="status-msg error" style="display:block">❌ '+h(errMsg(e))+'</div>'}
}
window.stEndSession=async function(id){if(!confirm('إنهاء جلسة هذا الطالب على هذا الجهاز؟'))return;try{await sessionRpc('revoke',{session_id:id});loadSessions()}catch(e){alert('❌ '+errMsg(e))}};
async function loadDeviceReports(){
  var el=$('st-device-reports');if(!el)return;
  try{var rows=await deviceRpc('list_reports');
    if(!rows||!rows.length){el.innerHTML='<div style="color:#64748b">لا توجد بلاغات معلّقة.</div>';return}
    var canManage=canManageStudentRecords();
    el.innerHTML=rows.map(function(x){return '<div class="wa-admin-row" style="grid-template-columns:1fr;margin-bottom:8px"><div><b>'+h(x.full_name)+'</b> · <span dir="ltr">'+h(x.reg_no)+'</span><div style="font-size:.83rem;margin-top:5px;white-space:pre-wrap">'+h(x.message)+'</div><div style="font-size:.74rem;color:#64748b;margin-top:5px">'+(x.device_type==='phone'?'هاتف':'كمبيوتر')+' · البلاغ: '+h(fmt(x.created_at))+' · بصمة الجهاز: <code>'+h(x.target_device_fingerprint||'')+'</code> · '+(x.target_active?'الجهاز نشط':'الجهاز غير نشط')+'</div>'+(x.has_image?'<div style="margin-top:7px"><button class="wa-save" style="background:#0369a1;padding:6px 11px;font-size:.78rem" onclick="stShowReportImage(\''+h(x.id)+'\')">🖼️ عرض إفادة التسجيل المرفقة</button></div>':'<div style="font-size:.74rem;color:#94a3b8;margin-top:6px">بدون صورة إثبات</div>')+'</div>'+(canManage?'<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><button class="wa-save" style="background:#b91c1c" onclick="stBanDevice(\''+h(x.id)+'\')">🚫 حظر الجهاز نهائياً</button><button class="wa-save" style="background:#64748b" onclick="stRejectDeviceReport(\''+h(x.id)+'\')">رفض البلاغ</button></div>':'')+'</div>'}).join('');
  }catch(e){el.innerHTML='<div class="status-msg error" style="display:block">❌ '+h(errMsg(e))+'</div>'}
}
window.stBanDevice=async function(id){if(!confirm('حظر هذا الجهاز نهائياً؟ ستُنهى جلساته ولن يستطيع التسجيل أو دخول المجتمع من هذا الجهاز.'))return;try{await deviceRpc('ban_report',{id:id,reason:'انتحال هوية طالب'});loadDeviceReports();loadSessions()}catch(e){alert('❌ '+errMsg(e))}};
window.stShowReportImage=async function(id){try{var d=await deviceRpc('report_image',{id:id});if(!d||!d.image){alert('لا توجد صورة لهذا البلاغ.');return}var o=document.createElement('div');o.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,.88);display:flex;align-items:center;justify-content:center;padding:14px;cursor:zoom-out';o.onclick=function(){o.remove()};var im=document.createElement('img');im.src=d.image;im.alt='إفادة التسجيل';im.style.cssText='max-width:100%;max-height:100%;border-radius:12px;background:#fff';o.appendChild(im);document.body.appendChild(o)}catch(e){alert('❌ '+errMsg(e))}};
window.stRejectDeviceReport=async function(id){if(!confirm('رفض هذا البلاغ دون حظر الجهاز؟'))return;try{await deviceRpc('reject_report',{id:id});loadDeviceReports()}catch(e){alert('❌ '+errMsg(e))}};
async function loadRegistrationSetting(){
  var el=$('st-registration-toggle');if(!el||!canManagePlatformSettings())return;
  try{var d=await deviceRpc('registration_status');el.checked=!!(d&&d.enabled)}catch(e){el.checked=true;console.warn(e)}
}
window.stToggleRegistration=async function(el){
  if(!el||!canManagePlatformSettings())return;
  var want=!!el.checked;
  try{var d=await deviceRpc('set_registration_enabled',{enabled:want});el.checked=!!(d&&d.enabled)}
  catch(e){el.checked=!want;alert('❌ '+errMsg(e))}
};
async function loadDeviceBans(){
  var el=$('st-device-bans');if(!el)return;
  try{var rows=await deviceRpc('list_bans');
    if(!rows||!rows.length){el.innerHTML='<div style="color:#64748b">لا توجد أجهزة محظورة.</div>';return}
    var canManage=canManageStudentRecords();
    el.innerHTML=rows.map(function(x){return '<div class="wa-admin-row" style="grid-template-columns:1fr;margin-bottom:8px"><div><b>'+h(x.full_name||'—')+'</b> · <span dir="ltr">'+h(x.reg_no||'')+'</span><div style="font-size:.76rem;color:#64748b;margin-top:4px">بصمة غير قابلة للعكس: <code>'+h(x.device_fingerprint||'')+'</code> · '+h(fmt(x.banned_at))+' · '+(x.active?'حظر فعّال':'أُلغي الحظر')+'</div><div style="font-size:.82rem;margin-top:4px">'+h(x.reason||'')+'</div></div>'+(canManage&&x.active&&x.report_id?'<button class="wa-save" style="background:#15803d" onclick="stUnbanDevice(\''+h(x.report_id)+'\')">✅ إلغاء الحظر</button>':'')+'</div>'}).join('');
  }catch(e){el.innerHTML='<div class="status-msg error" style="display:block">❌ '+h(errMsg(e))+'</div>'}
}
window.stUnbanDevice=async function(id){if(!confirm('إلغاء حظر هذا الجهاز؟ سيستطيع التسجيل من جديد من نفس المتصفح فقط.'))return;try{await deviceRpc('unban_report',{id:id});loadDeviceBans();loadDeviceReports()}catch(e){alert('❌ '+errMsg(e))}};

/* ---------- الحسابات ---------- */
function renderTabs(acc){
  var el=$('st-tabs');if(!el)return;acc=acc||{};
  var T=[['','🆕 أحدث التسجيلات',null],['pending','⏳ بانتظار الموافقة',acc.pending],['approved','✅ معتمدة',acc.approved],['rejected','⛔ مرفوضة',acc.rejected]];
  el.innerHTML=T.map(function(t){var on=st.status===t[0];return '<button class="wa-save" style="'+(on?'':'background:#e2e8f0;color:#0f172a')+'" onclick="stTab(\''+t[0]+'\')">'+t[1]+(t[2]!=null?' ('+(t[2]||0)+')':'')+'</button>'}).join('');
}
window.stTab=function(s){st.status=s;renderTabs();loadList()};
window.stSearch=function(){st.q=($('st-q').value||'').trim();loadList()};
var studentListRevision=0;
async function loadList(){
  var revision=++studentListRevision;
  var el=$('st-list');if(!el)return;el.innerHTML='⏳ جاري التحميل...';
  try{
    var rows=await rpc('list',{status:st.status,q:st.q});
    if(revision!==studentListRevision)return;
    if(!rows||!rows.length){el.innerHTML='<div style="color:#64748b;padding:10px">لا توجد حسابات في هذه القائمة.</div>';return}
    var canManage=canManageStudentRecords(),flags={};
    if(typeof isAdmin==='function' && isAdmin()){
      try{
        var result=await supabaseClient.rpc('student_owner',{p_action:'flags',p_args:{ids:rows.map(function(a){return a.id})}});
        if(!result.error && result.data)flags=result.data;
      }catch(ignore){}
    }
    if(revision!==studentListRevision)return;
    el.innerHTML=rows.map(function(a){
      var sp=a.spec&&SL[a.spec]?a.spec:'BA',lv=a.level||lvls(sp)[0];
      var badge=a.status==='pending'?'<span style="background:#fef3c7;color:#92400e;border-radius:8px;padding:2px 8px;font-size:.72rem;font-weight:800">بانتظار الموافقة</span>':a.status==='approved'?'<span style="background:#dcfce7;color:#166534;border-radius:8px;padding:2px 8px;font-size:.72rem;font-weight:800">معتمد'+(a.source==='roster'?' · من اللائحة':'')+'</span>':'<span style="background:#fee2e2;color:#991b1b;border-radius:8px;padding:2px 8px;font-size:.72rem;font-weight:800">مرفوض</span>';
      var actions=canManage?
        (a.status!=='approved'?'<select id="sp-'+a.id+'" style="width:auto" onchange="stRowSpec(\''+a.id+'\')">'+specOpts(sp)+'</select><select id="lv-'+a.id+'" style="width:auto">'+lvlOpts(sp,lv)+'</select><button class="wa-save" onclick="stDecide(\''+a.id+'\',true)">✅ موافقة</button>':'')+
        (a.status!=='rejected'?'<button class="wa-save" style="background:#ea580c" onclick="stDecide(\''+a.id+'\',false)">⛔ رفض</button>':'')+
        '<button class="wa-save" style="background:#64748b" onclick="stDelete(\''+a.id+'\')">🗑 حذف</button>'
        :'<span style="font-size:.78rem;color:#64748b;font-weight:700">عرض فقط</span>';
      var state=flags[a.id]||{};
      var tracks=Array.isArray(a.enrollments)&&a.enrollments.length?a.enrollments:[{spec:a.spec,level:a.level}];
      var studies=tracks.map(x=>h(SL[x.spec]||x.spec||'')+' · '+h(x.level||'')).join(' / ');
      if(a.status==='approved' && new Set(tracks.map(x=>x.level)).size>1)
        badge+=' <small class="st-multiple" style="color:#087147;font-weight:800">'+(tracks.length===2?'مسجّل في مستويين':'مسجّل في عدة مستويات')+'</small>';
      if(state.blocked){
        badge='<span style="color:#a62020;background:#fee2e2;border-radius:8px;padding:2px 8px;font-weight:800">محظور</span>';
        actions='';
      }
      if(state.hidden)badge+=' <small>صوت الطالب مخفي</small>';
      if(typeof isAdmin==='function' && isAdmin() && /^[a-f0-9-]{36}$/i.test(a.id))
        actions+='<button type="button" class="wa-save st-owner-edit" onclick="stOwnerOpen(\''+a.id+'\')">تعديل وإدارة الحظر</button>';
      return '<div class="wa-admin-row" style="grid-template-columns:1fr"><div><b>'+h(a.full_name)+'</b> '+badge+'<div style="font-size:.82rem;color:#64748b;margin-top:3px;direction:ltr;text-align:start">'+h(a.reg_no)+'</div>'+
        (a.note?'<div style="font-size:.78rem;color:#b45309;margin-top:3px">⚠️ '+h(a.note)+'</div>':'')+
        '<div style="font-size:.74rem;color:#94a3b8;margin-top:3px">'+h(fmt(a.created_at))+(a.status==='approved'?' · <bdi dir="ltr">'+studies+'</bdi>':'')+'</div></div>'+
        '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">'+actions+'</div></div>';
    }).join('');
  }catch(e){el.innerHTML='<div class="status-msg error" style="display:block">❌ '+h(errMsg(e))+'</div>'}
}
window.stDecide=async function(id,ok){
  var args={id:id,approve:ok};
  if(ok){args.spec=$('sp-'+id).value;args.level=$('lv-'+id).value}
  else if(!confirm('رفض هذا الحساب؟ لن يتمكن الطالب من الدخول بهذا الحساب.'))return;
  try{await rpc('decide',args);loadStats();loadList()}catch(e){alert('❌ '+errMsg(e))}
};
window.stDelete=async function(id){
  if(!confirm('حذف هذا الحساب نهائياً؟ يستطيع الطالب التسجيل من جديد.'))return;
  try{await rpc('delete',{id:id});loadStats();loadList()}catch(e){alert('❌ '+errMsg(e))}
};

/* ---------- شارة الطلبات المعلّقة على بطاقة اللوحة ---------- */
function badge(){
  try{
    if(typeof hasPermission!=='function'||!hasPermission('view_student_registrations')||!supabaseClient)return;
    rpc('stats').then(function(d){var n=(d.accounts||{}).pending||0,el=$('st-card-sub');if(el)el.textContent=n?('⏳ '+n+' حساب جديد · الطلاب النشطون يظهرون داخل الإحصاءات'):'لوائح الطلاب · إحصاءات نشاط ودخول الطلاب'}).catch(function(){});
  }catch(e){}
}
var _u=window.updateAdminDashboardCards;
if(typeof _u==='function'&&!_u.__stWrapped){var w=function(){var r=_u.apply(this,arguments);badge();return r};w.__stWrapped=true;window.updateAdminDashboardCards=w}
})();
