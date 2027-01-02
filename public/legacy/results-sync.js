/* ===== UNEM AutoSync v2: مراقبة iscae.mr/resultats ورفع النتائج تلقائياً (إضافة مستقلة — لا تغيّر أي وظيفة قائمة) ===== */
(function () {
  'use strict';
  var BASE = 'https://www.iscae.mr', EVERY = 20000, KEY = 'unem_autosync_v3';
  var report = '', enabled = false, running = false, timer = null, fails = {};
  try { var s0 = JSON.parse(localStorage.getItem(KEY) || '{}'); if (s0.enabled === true) enabled = true; } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ enabled: enabled })); } catch (e) {} }
  function $(id) { return document.getElementById(id); }
  function lookbackMs() { return (typeof window.__UNEM_LOOKBACK_DAYS === 'number' ? window.__UNEM_LOOKBACK_DAYS : 14) * 86400000; }
  function setSt(t) { var e = $('as-status'); if (e) e.textContent = t; }
  function log(m, c) {
    console.log('[AutoSync]', m);
    var b = $('as-log'); if (!b) return;
    var d = document.createElement('div'); d.style.color = c || '#0f172a';
    d.textContent = new Date().toLocaleTimeString() + ' — ' + m; b.insertBefore(d, b.firstChild);
    while (b.children.length > 150) b.removeChild(b.lastChild);
  }
  async function fetchVia(url, binary) {
    var target = new URL(url, BASE);
    var allowed = binary
      ? /^\/(?:sites\/default\/files|storage\/resultats)\/.+\.pdf$/i.test(target.pathname)
      : target.pathname === '/resultats';
    if (!allowed || target.username || target.password ||
        (target.origin !== BASE && target.origin !== 'https://iscae.mr')) {
      throw new Error('رابط خارج المسارات المعتمدة للمعهد');
    }
    var ctl = new AbortController(), timeout = setTimeout(function () { ctl.abort(); }, 90000);
    try {
      var r = await fetch(target.href, { signal: ctl.signal, cache: 'no-store',
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (binary) {
        var b = await r.blob(), h = new Uint8Array(await b.slice(0, 5).arrayBuffer());
        if (String.fromCharCode.apply(null, h).indexOf('%PDF') !== 0) throw new Error('ملف PDF غير صالح');
        return b;
      }
      var tx = await r.text();
      if (tx.indexOf('annee=') < 0 || tx.toLowerCase().indexOf('iscae') < 0) throw new Error('صفحة نتائج غير صالحة');
      return tx;
    } finally { clearTimeout(timeout); }
  }
  function norm(t) { return String(t || '').replace(/FC[\s\-_]*FP/gi, 'FCFP').replace(/IG[\s\-_]*FP/gi, 'IGFP'); }
  function mon(s) {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    var m = [['^ja', 0], ['^fe', 1], ['^mar', 2], ['^av', 3], ['^mai', 4], ['^juin', 5], ['^juil', 6], ['^ao', 7], ['^sep', 8], ['^oct', 9], ['^nov', 10], ['^de', 11]];
    for (var i = 0; i < m.length; i++) if (new RegExp(m[i][0]).test(s)) return m[i][1];
    return -1;
  }
  function pubTime(text) {
    var m = /(\d{1,2})\s+([A-Za-zÀ-ÿ]{3,9})\.?\s+(\d{4})/.exec(text || '');
    if (!m) return 0; var mo = mon(m[2]); if (mo < 0) return 0;
    return Date.UTC(+m[3], mo, +m[1]);
  }
  /* بنية الموقع: بطاقة لكل نشر = تاريخ + عنوان (رابط /resultats/slug) + ملفات PDF تحت /sites/default/files/ */
  function parse(html, yearHint) {
    var doc = new DOMParser().parseFromString(html, 'text/html'), out = [];
    doc.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || ''; if (!/\.pdf(\?|#|$)/i.test(href)) return;
      var url; try { url = new URL(href, BASE).href; } catch (e) { return; }
      var title = (a.textContent || '').replace(/\s+/g, ' ').replace(/^\s*PDF\s*/i, '').trim();
      var card = a, pubTitle = '', pubSlug = '', ts = 0;
      for (var i = 0; i < 10 && card.parentElement && card.parentElement !== doc.body; i++) {
        card = card.parentElement;
        var h = card.querySelector('a[href*="/resultats/"]');
        if (h && !/\.pdf/i.test(h.getAttribute('href') || '')) {
          pubTitle = (h.textContent || '').replace(/\s+/g, ' ').trim(); pubSlug = h.getAttribute('href') || '';
          ts = pubTime(card.textContent || ''); break;
        }
      }
      if (/class|s[eé]lection|master/i.test(pubTitle + ' ' + pubSlug)) return;
      var fname = ''; try { fname = decodeURIComponent(url.split('/').pop().split('?')[0]); } catch (e) { fname = url.split('/').pop(); }
      var d = detectFromFilename(norm(title)); if (!(d.major && d.level && d.semester)) d = detectFromFilename(norm(fname));
      if (!(d.major && d.level && d.semester)) { out.push({ skip: true, url: url, title: title }); return; }
      out.push({ url: url, title: title, fname: fname, major: d.major, level: d.level, semester: d.semester,
        year: d.year || yearHint, pub: pubSlug || pubTitle, pubTitle: pubTitle, ts: ts });
    });
    return out;
  }
  function shardOk(idx) { var sh = window.__UNEM_SHARD; return !sh || (idx % sh[1]) === sh[0]; }
  function secs(t0) { return Math.round((Date.now() - t0) / 1000) + 'ث'; }
  async function pass() {
    if (running) return; running = true; report = '';
    var t0 = Date.now();
    try {
      var sess = (await _supabase.auth.getSession()).data.session;
      if (!sess) { setSt('⏸ سجّل الدخول كمشرف لتبدأ المراقبة'); return; }
      await refreshResultsRole();
      if (!canUploadResults()) { setSt('⏸ هذا الحساب لا يملك صلاحية الرفع'); return; }
      setSt('🔎 جاري فحص iscae.mr ...');
      var home = await fetchVia(BASE + '/resultats?_t=' + Date.now(), false), ys = {}, m, re = /annee=(\d{4}-\d{4})/g;
      while ((m = re.exec(home))) ys[m[1]] = 1;
      var years = Object.keys(ys).sort().reverse().slice(0, 2), items = parse(home, years[0] || '');
      for (var yi = 1; yi < years.length; yi++) {
        try { items = items.concat(parse(await fetchVia(BASE + '/resultats?annee=' + years[yi] + '&_t=' + Date.now(), false), years[yi])); }
        catch (e) { log('تعذر فحص سنة ' + years[yi] + ': ' + e.message, '#b45309'); }
      }
      /* لكل (سنة|تخصص|مستوى|فصل) نبني المجموعة من أحدث نسخة لكل ملف (variant مثل L3BA / L32BA)،
         فإذا تغيّر بعض الملفات فقط بعد التظلمات تُدمج الجديدة مع القديمة غير المتغيرة ولا يضيع شيء */
      function variantOf(it) { var mm = /L[1-3]2?(?:FCFP|IGFP|GRH|TCM|SAE|BA|FC|IG|DI|RT)(?![A-Z])/.exec(norm(it.title).toUpperCase()); return mm ? mm[0] : it.fname; }
      var groups = {}, pdfs = 0, now = Date.now(), only = null;
      try { if (window.__UNEM_ONLY) only = new RegExp(window.__UNEM_ONLY, 'i'); } catch (e) {}
      items.forEach(function (it) {
        if (it.skip) return; pdfs++;
        var k = it.year + '|' + it.major + '|' + it.level + '|' + it.semester;
        if (!groups[k]) groups[k] = { key: k, ctx: { academicYear: it.year, major: it.major, level: it.level, semester: it.semester }, v: {} };
        var vv = variantOf(it); if (!groups[k].v[vv]) groups[k].v[vv] = it;   // الأول في الصفحة = الأحدث
      });
      var allKeys = Object.keys(groups).sort(), cand = [];
      allKeys.forEach(function (k2, idx) {
        var g2 = groups[k2];
        if (only && !only.test(k2)) return;
        if (!shardOk(idx)) return;                                    // توزيع المجموعات على عدة متصفحات
        if ((fails[k2] || 0) >= 3) return;
        g2.items = Object.keys(g2.v).map(function (x) { return g2.v[x]; });
        g2.maxTs = Math.max.apply(null, g2.items.map(function (x) { return x.ts || 0; }));
        g2.pubTitle = g2.items.slice().sort(function (p, q) { return (q.ts || 0) - (p.ts || 0); })[0].pubTitle;
        if (g2.maxTs && now - g2.maxTs > lookbackMs()) return;        // نشر قديم: خارج نافذة المراقبة
        cand.push(g2);
      });
      /* فحص قاعدة البيانات لكل المجموعات بالتوازي */
      var todo = [];
      await Promise.all(cand.map(async function (g2) {
        var c = g2.ctx, row = null;
        try {
          var q = await _supabase.from('results_metadata').select('*').match({ academic_year: c.academicYear, major: c.major, level: c.level, semester: c.semester }).order('created_at', { ascending: false }).limit(1);
          if (q.error) throw q.error; row = q.data && q.data[0];
        } catch (e) { log('تعذر التحقق من قاعدة البيانات: ' + (e.message || e), '#b45309'); return; }
        if (!row) g2.mode = 'new';
        else { var rt = row.created_at ? Date.parse(row.created_at) : 0; if (rt && g2.maxTs && g2.maxTs > rt) g2.mode = 'update'; }  // نُشرت نسخة أحدث بعد آخر رفع
        if (g2.mode) todo.push(g2);
      }));
      if (!todo.length) { setSt('✅ آخر فحص: ' + new Date().toLocaleTimeString() + ' — ' + pdfs + ' ملف PDF مفهوم على الموقع — لا جديد'); return; }
      /* المعالجة بالتوازي (CONC مجموعات في آن واحد) */
      var CONC = Math.max(1, +window.__UNEM_CONC || 3), cursor = 0, okList = [], badList = [];
      log('🚀 بدء رفع ' + todo.length + ' مجموعة (توازي ' + Math.min(CONC, todo.length) + ')', '#0369a1');
      async function handle(g2) {
        var c = g2.ctx, label = c.major + ' ' + c.level + ' ' + c.semester + ' ' + c.academicYear, tg = Date.now();
        log((g2.mode === 'update' ? '🔄 نسخة محدّثة: ' : '🆕 نتائج جديدة: ') + label + ' — ' + g2.pubTitle + ' (' + g2.items.length + ' ملف)', '#0369a1');
        try {
          var files = await Promise.all(g2.items.map(async function (it, fi) {
            var blob = await fetchVia(it.url, true);
            var nm = (it.fname || ('file' + fi + '.pdf')).replace(/[\\/:*?"<>|]+/g, '_');
            return new File([blob], /\.pdf$/i.test(nm) ? nm : nm + '.pdf', { type: 'application/pdf' });
          }));
          var ph = {}, lastN = '', lastT = Date.now();
          function mark(n) { var nw = Date.now(); if (lastN) ph[lastN] = (ph[lastN] || 0) + (nw - lastT); lastN = n; lastT = nw; }
          var dlSec = secs(tg);
          var res = await processBulkGroup(files, c, function (t) { setSt('⚙️ ' + label + ' — ' + t); var n = String(t).split('...')[0].split('(')[0].replace(/[\d\-–]+/g, '').replace(/\s+من\s*/g, ' ').replace(/\s+/g, ' ').trim(); if (n !== lastN) mark(n); });
          mark('');
          if (!res || !res.ok) throw new Error((res && res.error) || 'فشل المعالجة');
          try { globalFilesCache = null; } catch (e) {}
          log('✅ تم الرفع: ' + label + ' — ' + res.count + ' طالب (' + secs(tg) + ')', 'green');
          var brk = 'تنزيل ' + dlSec + ' | ' + Object.keys(ph).filter(function (n) { return ph[n] >= 1000; }).map(function (n) { return n + ' ' + Math.round(ph[n] / 1000) + 'ث'; }).join(' | ');
          log('⏱ ' + label + ': ' + brk, '#475569');
          okList.push({ g: g2, label: label, count: res.count, sec: secs(tg), brk: brk });
        } catch (e) {
          fails[g2.key] = (fails[g2.key] || 0) + 1;
          log('❌ فشل ' + label + ' (' + fails[g2.key] + '/3): ' + (e.message || e), 'red');
          badList.push({ g: g2, label: label, err: (e.message || String(e)), n: fails[g2.key] });
        }
      }
      async function lane() { while (cursor < todo.length) { await handle(todo[cursor++]); } }
      await Promise.all(Array.from({ length: Math.min(CONC, todo.length) }, lane));
      try { applyDisplayMode(); } catch (e) {}
      setSt('✅ اكتمل: ' + okList.length + ' نجاح / ' + badList.length + ' فشل في ' + secs(t0));
      /* تقرير محلي للمشرف */
      var kindOf = function (c) { return c.semester === 'ANNUEL' ? 'Résultat Annuel' : 'Semestre ' + c.semester.replace('S', ''); };
      var lines = [];
      okList.forEach(function (o) { lines.push((o.g.mode === 'update' ? '🔄 تحديث: ' : '✅ رفع: ') + o.label + ' — ' + kindOf(o.g.ctx) + ' — ' + o.count + ' طالب [' + o.g.pubTitle + '] (' + o.sec + ')\n   ⏱ ' + o.brk); });
      badList.forEach(function (o) { lines.push('❌ فشل (' + o.n + '/3): ' + o.label + ' — ' + o.err); });
      var sub = (badList.length ? '⚠️ ' : '✅ ') + 'الرفع التلقائي ISCAE — نجح ' + okList.length + (badList.length ? ' / فشل ' + badList.length : '') + ' (' + secs(t0) + ')';
      var body = lines.join('\n') + '\n\nمدة الدفعة: ' + secs(t0) + '\nالوقت: ' + new Date().toLocaleString();
      if (badList.some(function (o) { return o.n >= 3; })) body += '\n\nالتخصصات التي فشلت 3 مرات تحتاج رفعاً يدوياً:\n' + badList.filter(function (o) { return o.n >= 3; }).map(function (o) { return o.g.items.map(function (x) { return x.url; }).join('\n'); }).join('\n');
      report = sub + '\n' + body;
    } catch (e) {
      setSt('⚠️ تعذر الفحص المباشر. يمكنك استخدام الرفع اليدوي. ' + (e.message || e)); log('⚠️ ' + (e.message || e), '#b45309');
    } finally { running = false; }
  }
  function schedule() { if (timer) { clearInterval(timer); timer = null; } if (enabled) timer = setInterval(pass, EVERY); }
  window.UnemAutoSync = {
    setEnabled: function (v) { enabled = !!v; save(); schedule(); log(enabled ? '▶️ تم تفعيل المراقبة' : '⏹ تم إيقاف المراقبة'); if (enabled) pass(); },
    runNow: function () { pass(); },
    isBusy: function () { return running; },
    copyReport: async function () {
      if (running) { log('يرجى انتظار انتهاء الفحص'); return; }
      var summary = report || $('as-status').textContent;
      if (!summary || summary === '—') { log('ابدأ فحصًا أولاً'); return; }
      try { await navigator.clipboard.writeText(summary); log('تم نسخ تقرير الفحص', 'green'); }
      catch (e) { log(summary); log('تعذّر النسخ التلقائي. يمكنك تحديد التقرير ونسخه يدويًا.'); }
    }
  };
  function init() { var cb = $('as-enabled'); if (cb) cb.checked = enabled; schedule(); if (enabled) setTimeout(pass, 8000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
