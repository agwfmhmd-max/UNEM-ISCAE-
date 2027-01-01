// UNEM ISCAE Service Worker
// ملاحظة: التطبيق يقرأ رقم الإصدار من CACHE_NAME لعرض رسالة التحديث المناسبة.
const CACHE_NAME = "unem-iscae-v66";
const PRECACHE = ["/", "/login", "/unem-gate.js?v=66", "/student.css?v=54", "/login-support.js?v=2027", "/manifest.json", "/icon-192.png"];

self.addEventListener("install", (event) => {
  // التخزين المسبق لا يجوز أن يؤخر تفعيل الـ Service Worker: على الشبكات البطيئة (iPhone/Samsung)
  // كان تحميل الصفحة الرئيسية الكبيرة يُبقي الـ SW في حالة installing فتفشل خدمة الإشعارات.
  const precache = caches
    .open(CACHE_NAME)
    .then((cache) => Promise.all(PRECACHE.map((u) => cache.add(u).catch(() => {}))))
    .catch(() => {});
  const cap = new Promise((resolve) => setTimeout(resolve, 3000));
  event.waitUntil(Promise.race([precache, cap]));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("unem-iscae-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "GET_SW_CACHE_NAME") {
    const port = event.ports && event.ports[0];
    if (port) port.postMessage({ cacheName: CACHE_NAME });
    return;
  }
  if (event.data && (event.data.type === "SKIP_WAITING" || event.data.action === "skipWaiting"))
    self.skipWaiting();
});

/* ===================== إشعارات Push حقيقية ====================== *
 * تصل هذه الأحداث من متصفح المستخدم حتى لو كان الموقع مغلقاً تماماً،
 * لأن Service Worker يبقى نشطاً في الخلفية طالما الاشتراك قائم.
 * ================================================================= */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "UNEM ISCAE", body: (event.data && event.data.text()) || "" };
  }

  const title = data.title || "UNEM ISCAE";
  const options = {
    body: data.body || "",
    icon: data.icon || "/icon-192.png",
    badge: "/icon-192.png",
    dir: "rtl",
    lang: "ar",
    tag: data.tag || "unem-iscae-notification",
    renotify: true,
    data: { url: data.url || "/" },
  };

  // إشعارات الرسائل/المنشورات العادية (quiet) لا تظهر إن كان التطبيق مفتوحًا أمام الطالب؛ الإشارات والإعلانات تظهر دائمًا.
  const show = async () => {
    if (data.quiet) {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (wins.some((c) => c.visibilityState === "visible")) return;
    }
    const shown = self.registration.showNotification(title, options);
    if (options.tag === "student-voice" || options.tag === "student-voice-moderation") {
      return Promise.all([shown, self.clients.matchAll({ type: "window" }).then((pages) => {
        for (const page of pages) page.postMessage({ type: "student-voice" });
      })]);
    }
    return shown;
  };
  event.waitUntil(show());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((allClients) => {
      for (const client of allClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          client.focus();
          if ("navigate" in client) client.navigate(targetUrl);
          return;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("authorization") || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // لا نخزن نداءات الـ API إطلاقاً
  if (url.pathname.startsWith("/api/") || /^\/admin-(logins|rooms|footer|feedback)\/?$/.test(url.pathname)) return;

  // Exact-version static resources only. Never cache a response for session or API data here.
  const versionedPublic = /^(?:\/(?:unem-gate|unem-study|login-support|student|voice|mda-action)\.js|\/student\.css|\/legacy\/(?:unem-membership-card\.js|unem-membership-card-template\.png|membership-pdf\.js))$/.test(url.pathname)
    && /^\?v=[\w.-]{1,40}$/.test(url.search);
  const immutableAsset = versionedPublic || (/^\/legacy\/app\//.test(url.pathname) && /^[a-f0-9]{10}$/.test(url.searchParams.get("v") || "")) ||
    /^\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|png|webp|svg)$/i.test(url.pathname);
  const canCache = (response) => {
    if (
      !response ||
      !response.ok ||
      response.type !== "basic" ||
      req.headers.has("authorization") ||
      response.headers.has("set-cookie")
    )
      return false;
    const cacheControl = response.headers.get("cache-control") || "";
    if (/(?:^|,)\s*(?:private|no-store|no-cache)(?:\s|,|$)/i.test(cacheControl)) return false;
    const vary = (response.headers.get("vary") || "")
      .toLowerCase()
      .split(",")
      .map((x) => x.trim());
    return !vary.includes("*") && !vary.includes("cookie") && !vary.includes("authorization");
  };
  const saveIfPublic = async (response) => {
    if (canCache(response)) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(req, response.clone());
      } catch { /* Storage pressure must not discard a successful network response. */ }
    }
    return response;
  };

  if (immutableAsset) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req, { cacheName: CACHE_NAME }).catch(() => null);
        if (cached) return cached;
        try {
          return await saveIfPublic(await fetch(req));
        } catch {
          return Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then(saveIfPublic)
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === "navigate") return (await caches.match("/")) || Response.error();
        return Response.error();
      }),
  );
});
