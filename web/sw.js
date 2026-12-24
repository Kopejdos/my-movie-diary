// =====================================================================
// My Movie Diary – service worker (PWA; rychlé načítání od V1.4.1)
//
// • Stránky (index.html, privacy.html, terms.html): síť první, při výpadku / pomalé
//   síti (> 3 s) uložená verze. V hlavičce mají číslo sestavení (<meta name="build">).
// • Soubory webu (JS, CSS, ikony) od V4.11:
//     – stránka má stejné sestavení jako tenhle service worker → hned z mezipaměti, bez dotazů na server,
//     – stránka je novější (právě se vydala nová verze) → ze sítě, takže se nová verze ukáže už při
//       prvním načtení; nový service worker si ji mezitím uloží.
//   Dřív se každý soubor při každém otevření ověřoval na serveru (V3.1.5).
// • Supabase (data, přihlášení) a obrázky TMDB: prohlížeč sám (bez SW).
//
// Číslo sestavení doplní nasazení (.github/workflows/deploy-pages.yml) sem i do stránek. Bez něj
// („dev“ = spuštěno ze zdrojáků) jdou soubory vždy ze sítě, aby se úpravy hned ukázaly.
// =====================================================================

const VERSION = "mmd-v4122";     // V4.12.1: nová kategorie Romance
const BUILD = "dev";
const DEV = BUILD === "dev";
const CACHE = `${VERSION}-${BUILD}`;

// Uloží se při instalaci, aby aplikace šla otevřít i offline
const SHELL = [
    "./",
    "index.html",
    "privacy.html",
    "terms.html",
    "manifest.webmanifest",
    "css/style.css",
    "css/themes.css",
    "vendor/supabase-lite-2.119.0.min.js",
    "fonts/inter-latin-wght-normal.woff2",
    "fonts/chakra-petch-latin-600-normal.woff2",
    "fonts/chakra-petch-latin-700-normal.woff2",
    "js/app.js",
    "js/config.js",
    "js/supabase.js",
    "js/router.js",
    "js/texts.js",
    "js/i18n/en.js",            // ostatní jazyky (V4.2) si mezipaměť uloží při prvním použití
    "js/catalog-i18n.js",
    "js/catalog-store.js",
    "js/catalog-db.js",
    "js/dom.js",
    "js/theme.js",
    "js/colors.js",
    "js/prefs.js",
    "js/pwa.js",
    "js/auth.js",
    "js/account-language.js",
    "js/data.js",
    "js/db.js",
    "js/admin.js",
    "js/achievements.js",
    "js/cache.js",
    "js/captcha.js",
    "js/ratings.js",
    "js/search.js",
    "js/stats.js",
    "js/social.js",
    "js/today.js",
    "js/tmdb-refresh.js",
    "js/catalog-fill.js",
    "js/compare.js",
    "js/requests.js",
    "js/lists.js",
    "js/settings.js",
    "js/guide.js",
    "js/perks.js",
    "js/badges.js",
    "js/collection-texts.js",
    "js/soon-filter.js",
    "js/film-detail-data.js",
    "js/film-page-data.js",
    "js/favorites.js",
    "js/jump-back.js",
    "js/filing.js",
    "js/admin-log.js",
    "js/legal.js",
    "js/views/universes.js",
    "js/views/universe.js",
    "js/views/watchlist.js",
    "js/views/search.js",
    "js/views/stats.js",
    "js/views/public-profile.js",
    "js/views/about.js",
    "js/views/password.js",
    "js/views/email-change.js",
    "js/views/rating.js",
    "js/views/today.js",
    "js/views/coming-soon.js",
    "js/views/upcoming.js",
    "js/views/friends.js",
    "js/views/compare.js",
    "js/views/requests.js",
    "js/views/collection-editor.js",
    "js/views/tmdb-search-panel.js",
    "js/views/admin-requests.js",
    "js/views/admin-search.js",
    "js/views/admin-series.js",
    "js/views/admin-filing.js",
    "js/views/admin-refresh.js",
    "js/views/admin-fill.js",
    "js/views/lists.js",
    "js/views/list.js",
    "js/views/list-picker.js",
    "js/views/list-card.js",
    "js/views/list-button.js",
    "js/views/film-controls.js",
    "js/views/film-detail.js",
    "js/views/film.js",
    "js/views/favorites.js",
    "js/views/jump-back.js",
    "js/views/modal.js",
    "js/views/admin-reports.js",
    "js/views/achievements.js",
    "js/views/login.js",
    "js/views/register.js",
    "js/views/profile.js",
    "js/views/settings.js",
    "js/views/appearance.js",
    "js/views/collapsible.js",
    "js/views/admin.js",
    "js/views/admin-universe.js",
    "js/views/admin-builder.js",
    "js/views/admin-translations.js",
    "js/views/admin-activity.js",
    "js/views/guide.js",
    "js/views/help.js",
    "js/views/not-found.js",
    "icons/icon-192.png",
    "icons/icon-512.png",
    "icons/favicon.png",
];

const pageBuild = (html) => html.match(/<meta name="build" content="([^"]*)"/)?.[1] ?? null;
/** Adresa souboru pro stažení – číslo sestavení obejde mezipaměti po cestě, ve kterých může být ještě stará verze. */
const versioned = (url) => (DEV ? url : `${url}?v=${BUILD}`);

self.addEventListener("install", (event) => {
    event.waitUntil(install().then(() => self.skipWaiting()));
});

async function install() {
    const extras = await usedFiles();
    const cache = await caches.open(CACHE);
    const save = async (url) => {
        const response = await fetch(versioned(url), { cache: "reload" });
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        await cache.put(url, response);
    };
    try {
        await Promise.all(SHELL.map(save));
        const page = await (await cache.match("index.html")).text();
        if (pageBuild(page) !== BUILD) throw new Error("Deployment not finished");      // zkusí se při další návštěvě
    } catch (error) {
        await caches.delete(CACHE);
        throw error;
    }
    await Promise.all(extras.map((url) => save(url).catch(() => {})));
}

/** Soubory navíc, které uživatel používal v minulé verzi (jazyk, písma vzhledu) – uloží se i v nové. */
async function usedFiles() {
    const base = new URL("./", self.location).href;
    const used = new Set();
    for (const name of await caches.keys()) {
        for (const { url } of await (await caches.open(name)).keys()) {
            if (url.startsWith(base) && !url.includes("?")) used.add(url.slice(base.length));
        }
    }
    for (const url of ["", NEWER, ...SHELL]) used.delete(url);
    return [...used];
}

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
            // stránka otevřená ve starší verzi nabídne obnovení (js/pwa.js)
            .then(() => self.clients.matchAll({ type: "window" }))
            .then((pages) => { for (const page of pages) page.postMessage({ type: "update-available", build: BUILD }); }),
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;          // Supabase, TMDB… řeší prohlížeč

    if (request.mode === "navigate") {
        event.respondWith(openPage(request));
    } else if (url.pathname.includes("/vendor/") || url.pathname.includes("/fonts/")) {
        event.respondWith(cacheFirst(request));               // verze v názvu – nemění se
    } else {
        event.respondWith(openFile(request));
    }
});

/** Stránka: síť první (limit 3 s), jinak uložená. Podle čísla sestavení se pozná nová verze webu. */
async function openPage(request) {
    const cache = await caches.open(CACHE);
    const saved = () => cache.match(request, { ignoreSearch: true }).then((r) => r ?? cache.match("index.html"));
    const network = fetch(request, { cache: "no-cache" }).then(async (response) => {
        const build = response.ok ? pageBuild(await response.clone().text()) : null;
        return { response, newer: build !== null && build !== BUILD };
    });
    let result;
    try {
        result = await withLimit(network, 3000);
        if (!result) {
            const page = await saved();
            result = page ? { response: page, newer: false } : await network;
        }
    } catch {
        const page = await saved();
        if (!page) throw new Error("Offline and not cached");
        result = { response: page, newer: false };
    }
    await setNewer(result.newer);
    if (result.newer) self.registration.update().catch(() => {});
    return result.response;
}

/** Soubor webu: z mezipaměti; u novější stránky (a při vývoji) ze sítě. */
async function openFile(request) {
    const newer = await isNewer();
    if (!newer && !DEV) return cacheFirst(request);

    const cache = await caches.open(CACHE);
    const network = fetch(request, { cache: "no-cache" }).then((response) => {
        // soubory novější verze do staré mezipaměti nepatří – offline by se smíchaly dvě verze
        if (response.ok && !newer) cache.put(request, response.clone());
        return response;
    });
    try {
        return (!newer && await withLimit(network, 2500)) || (!newer && await cache.match(request, { ignoreSearch: true })) || await network;
    } catch {
        const saved = await cache.match(request, { ignoreSearch: true });
        if (saved) return saved;
        throw new Error("Offline and not cached");
    }
}

/** Soubor z mezipaměti; co v ní není (jiný jazyk, písmo), se stáhne a uloží. */
async function cacheFirst(request) {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request);
    if (saved) return saved;
    const response = await fetch(versioned(request.url), { cache: "no-cache" });
    if (response.ok) cache.put(request, response.clone());
    return response;
}

/** Výsledek, nebo null po uplynutí limitu. */
function withLimit(promise, ms) {
    return Promise.race([promise, new Promise((resolve) => { setTimeout(resolve, ms, null); })]);
}

// Je otevřená stránka novější než tenhle service worker? Prohlížeč ho může mezitím uspat,
// proto je odpověď i v mezipaměti.
const NEWER = "newer-build";
let newerPage;

async function isNewer() {
    if (DEV) return false;
    newerPage ??= Boolean(await (await caches.open(CACHE)).match(NEWER));
    return newerPage;
}

async function setNewer(value) {
    if (DEV || value === await isNewer()) return;
    newerPage = value;
    const cache = await caches.open(CACHE);
    if (value) await cache.put(NEWER, new Response("1"));
    else await cache.delete(NEWER);
}
