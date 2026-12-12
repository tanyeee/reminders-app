// GitHub API は対象外。画面一式がそろったときだけ新しい版へ切り替える。
const CACHE = "rem-shell-ea0d583061c0";
const SHELL = ["./", "./style.css", "./app.js", "./core.js", "./github.js", "./memo.js", "./list.js", "./usage.js", "./notebook.css", "./view.js", "./manifest.webmanifest", "./icon-180.png", "./icon-512.png"];
const root = new URL("./", self.location.href);
const files = new Set(SHELL.map(path => new URL(path, root).href));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 配信直後に旧版のHTMLと新版のJSが混在しないよう、版別URLから取得する。
    await Promise.all([...files].map(async key => {
      const url = new URL(key);
      url.searchParams.set("rem-build", CACHE);
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("画面ファイルを取得できません");
      if (key === root.href && !(await res.clone().text()).includes('name="rem-build" content="' + CACHE + '"'))
        throw new Error("配信中の画面と版が異なります");
      await cache.put(key, res);
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith("rem-shell-") && k !== CACHE).map(k => caches.delete(k)));
  })());
});
self.addEventListener("message", event => {
  if (event.data === "rem-build") event.source?.postMessage({ remBuild: CACHE });
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== root.origin) return;
  url.search = "";
  url.hash = "";
  if (url.href === new URL("index.html", root).href) url.href = root.href;
  if (!files.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(url.href) || fetch(event.request, { cache: "reload" });
  })());
});
