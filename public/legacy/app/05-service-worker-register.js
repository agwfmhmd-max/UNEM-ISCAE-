
      let newWorker;
      if ('serviceWorker' in navigator) {
        const __unemSwBoot = () => {
          navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(reg => {
            if (!reg) return; // Registration can be unavailable in restricted browsing contexts.
            console.log('SW Registered');
            
            // A focus change often fires both events. Share one update check per
            // interval across tabs, and let registration handle the first installation.
            const period = 15 * 60 * 1000;
            const checkKey = 'unem_sw_checked_at';
            let lastCheck = 0;
            async function checkWorker() {
                if (document.hidden || navigator.onLine === false) return;
                const now = Date.now();
                try {
                    const other = Number(localStorage.getItem(checkKey));
                    if (other > lastCheck && other <= now) lastCheck = other;
                } catch {}
                if (lastCheck && now >= lastCheck && now - lastCheck < period) return;
                lastCheck = now;
                try { localStorage.setItem(checkKey, String(now)); } catch {}
                if (reg.installing || !reg.active) return;
                try {
                    await reg.update();
                } catch {
                    lastCheck = 0;
                    try { if (localStorage.getItem(checkKey) === String(now)) localStorage.removeItem(checkKey); } catch {}
                }
            }
            window.addEventListener('focus', checkWorker);
            document.addEventListener('visibilitychange', checkWorker);
            setInterval(checkWorker, period);
            checkWorker();

            const readWorkerCacheName = worker => new Promise(resolve => {
              if (!worker) { resolve(null); return; }
              const channel = new MessageChannel();
              const timer = setTimeout(() => { channel.port1.close(); resolve(null); }, 1200);
              channel.port1.onmessage = event => {
                clearTimeout(timer);
                channel.port1.close();
                resolve(event.data && event.data.cacheName || null);
              };
              try { worker.postMessage({ type: 'GET_SW_CACHE_NAME' }, [channel.port2]); }
              catch (_) { clearTimeout(timer); resolve(null); }
            });
            const getActiveCacheName = async (worker, waitingName) => {
              const reported = await readWorkerCacheName(worker);
              if (reported) return reported;
              try {
                const keys = await caches.keys();
                return keys.filter(key => /^unem-iscae-v\d+$/i.test(key) && key !== waitingName).sort((a,b) => {
                  const av = Number((a.match(/v(\d+)/i)||[])[1] || 0);
                  const bv = Number((b.match(/v(\d+)/i)||[])[1] || 0);
                  return bv-av;
                })[0] || null;
              } catch (_) { return null; }
            };
            const showVersionUpdate = versionNumber => {
              let customMsg = currentLang === 'ar'
                ? (typeof i18n !== 'undefined' && i18n['ar']['update_msg'] ? i18n['ar']['update_msg'] : 'تحديث جديد متاح للموقع 🔄')
                : (typeof i18n !== 'undefined' && i18n['fr']['update_msg'] ? i18n['fr']['update_msg'] : 'Une nouvelle mise à jour est disponible 🔄');
              let semesterNumber = 0;
              let isAppeal = false;
              if (versionNumber >= 1000 && versionNumber <= 6000 && versionNumber % 1000 === 0) {
                semesterNumber = versionNumber / 1000;
              } else if (versionNumber >= 10000 && versionNumber <= 60000 && versionNumber % 10000 === 0) {
                semesterNumber = versionNumber / 10000;
                isAppeal = true;
              }
              if (semesterNumber > 0) {
                customMsg = currentLang === 'ar'
                  ? (isAppeal ? `نتائج S${semesterNumber} بعد التظلمات أصبحت متاحة 🎓` : `نتائج S${semesterNumber} أصبحت متاحة في الموقع 🎓`)
                  : (isAppeal ? `Les résultats de S${semesterNumber} après recours sont disponibles 🎓` : `Les résultats de S${semesterNumber} sont disponibles 🎓`);
              }
              const updateSpan = document.querySelector('#update-toast > span > span');
              if (updateSpan) updateSpan.textContent = customMsg;
              document.getElementById('update-toast')?.classList.add('show');
            };
            reg.addEventListener('updatefound', () => {
              newWorker = reg.installing;
              if (!newWorker) return;
              const installingWorker = newWorker;
              installingWorker.addEventListener('statechange', async () => {
                if (installingWorker.state !== 'installed' || !navigator.serviceWorker.controller) return;
                const waitingName = await readWorkerCacheName(installingWorker);
                const activeName = await getActiveCacheName(navigator.serviceWorker.controller, waitingName);
                if (!activeName || !waitingName || activeName === waitingName) return;
                const versionMatch = waitingName.match(/[vV](\d+)/);
                showVersionUpdate(versionMatch ? Number(versionMatch[1]) : 0);
              });
            });
          }).catch(err => { console.warn('SW registration failed:', err); });
          
          let refreshing;
          let hadController = !!navigator.serviceWorker.controller;
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            // أول تثبيت للـ SW (clients.claim) لا يستدعي إعادة تحميل — كانت تقاطع تفعيل الإشعارات.
            if (!hadController) { hadController = true; return; }
            if (refreshing) return;
            refreshing = true;
            window.location.reload();
          });
        };
        if (document.readyState === 'complete') __unemSwBoot();
        else window.addEventListener('load', __unemSwBoot);

        document.getElementById('update-btn').addEventListener('click', () => {
          document.getElementById('update-toast').classList.remove('show');
          if (newWorker) { newWorker.postMessage({ action: 'skipWaiting' }); } 
          else { window.location.reload(); }
        });
      }
    