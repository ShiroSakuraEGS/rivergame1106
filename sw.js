/**
 * 《瓦磘溝探索之旅》Service Worker
 * 版本號每次改動都要往上加。回滾時也要再加一次，不要退回舊版號，
 * 否則已經快取新版的瀏覽器不會再更新。
 * 程式碼走 network-first，圖片走 stale-while-revalidate。
 * 背景音樂不快取（離線只保留合成音效）。sw.js 本身不快取，避免更新被舊檔卡住。
 */

const CACHE_NAME = "waoyao-river-cache-v3";

const ASSETS_TO_CACHE = [
    "./",
    "./index.html",
    "./manifest.json",
    "./sitemap.xml",
    "./robots.txt",
    "./css/style.css",
    "./css/animations.css",
    "./js/storyData.js",
    "./js/audioManager.js",
    "./js/gameEngine.js",
    "./js/main.js",
    "./assets/images/cover.webp",
    "./assets/images/player.webp",
    "./character/小水滴.webp",
    "./character/小白鷺.webp",
    "./character/河伯伯.webp",
    "./character/泥土精靈.webp",
    "./character/醜泥怪.webp"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE)).then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(
            keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )).then(() => self.clients.claim())
    );
});

function isAppCode(url) {
    const path = url.pathname;
    return path.endsWith("/")
        || path.endsWith(".html")
        || path.endsWith(".css")
        || path.endsWith(".js")
        || path.endsWith(".json")
        || path.endsWith(".xml")
        || path.endsWith(".txt");
}

async function networkFirst(request) {
    const cache = await caches.open(CACHE_NAME);
    try {
        const response = await fetch(request);
        if (response && response.ok) {
            cache.put(request, response.clone());
        }
        return response;
    } catch (err) {
        const cached = await cache.match(request);
        if (cached) return cached;
        return cache.match("./index.html");
    }
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    const network = fetch(request).then((response) => {
        if (response && response.ok) {
            cache.put(request, response.clone());
        }
        return response;
    }).catch(() => null);
    if (cached) return cached;
    const fresh = await network;
    if (fresh) return fresh;
    return cache.match("./index.html");
}

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;

    let url;
    try {
        url = new URL(request.url);
    } catch (err) {
        return;
    }
    if (url.origin !== self.location.origin) return;

    if (url.pathname.endsWith("/sw.js") || url.pathname.endsWith(".mp3")) {
        event.respondWith(fetch(request));
        return;
    }

    if (isAppCode(url)) {
        event.respondWith(networkFirst(request));
        return;
    }

    event.respondWith(staleWhileRevalidate(request));
});
