// Service worker (V4.11): soubory z mezipaměti, nová verze hned při prvním načtení, úplný seznam souborů.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../web/", import.meta.url);
const source = readFileSync(new URL("sw.js", root), "utf8");
const BASE = "https://example.com/app/";
const html = (build) => `<!DOCTYPE html><meta name="build" content="${build}"><title>x</title>`;

/** Spustí sw.js s falešným prohlížečem. site = { build, offline }; mezipaměti přežijí výměnu verze. */
function start(build, site, stores = new Map()) {
    const handlers = {};
    const requests = [];
    const messages = [];
    const key = (request, ignoreSearch) => {
        const url = new URL(typeof request === "string" ? request : request.url, BASE);
        if (ignoreSearch) url.search = "";
        return url.href;
    };
    const openCache = (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const store = stores.get(name);
        return {
            match: async (request, options) => store.get(key(request, options?.ignoreSearch))?.clone(),
            put: async (request, response) => { store.set(key(request), response); },
            delete: async (request) => store.delete(key(request)),
            keys: async () => [...store.keys()].map((url) => ({ url })),
        };
    };
    const context = vm.createContext({
        URL, Response, Promise, setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), console,
        location: new URL("sw.js", BASE),
        Request: class { constructor(url) { this.url = new URL(url, BASE).href; } },
        caches: { open: async (name) => openCache(name), keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) },
        fetch: async (request) => {
            const url = new URL(typeof request === "string" ? request : request.url, BASE);
            requests.push(url.href.slice(BASE.length));
            if (site.offline) throw new TypeError("offline");
            const isPage = url.pathname === "/app/" || url.pathname.endsWith(".html");
            return new Response(isPage ? html(site.build) : `${url.pathname} ${site.build}`);
        },
    });
    context.self = Object.assign(context, {
        addEventListener: (type, fn) => { handlers[type] = fn; },
        skipWaiting: async () => {},
        clients: { claim: async () => {}, matchAll: async () => [{ postMessage: (message) => messages.push(message) }] }, registration: { update: async () => {} },
    });
    vm.runInContext(source.replace('const BUILD = "dev"', `const BUILD = "${build}"`), context);
    const lifecycle = (type) => { let done; handlers[type]({ waitUntil: (promise) => { done = promise; } }); return done; };
    const get = async (path, mode = "cors") => {
        let answer;
        handlers.fetch({ request: { url: BASE + path, method: "GET", mode }, waitUntil() {}, respondWith: (promise) => { answer = promise; } });
        return (await answer).text();
    };
    return { stores, requests, messages, get, install: () => lifecycle("install"), activate: () => lifecycle("activate"), open: () => get("", "navigate") };
}

async function installed(build, site, stores) {
    const worker = start(build, site, stores);
    await worker.install();
    await worker.activate();
    worker.requests.length = 0;
    return worker;
}

test("beze změny verze – jeden dotaz na stránku, soubory z mezipaměti", async () => {
    const worker = await installed("A", { build: "A" });
    assert.match(await worker.open(), /content="A"/);
    assert.match(await worker.get("js/app.js"), / A$/);
    assert.match(await worker.get("css/style.css"), / A$/);
    assert.deepEqual(worker.requests, [""]);
});

test("nová verze – už první načtení dostane nové soubory a do staré mezipaměti se neuloží", async () => {
    const site = { build: "A" };
    const worker = await installed("A", site);
    site.build = "B";
    assert.match(await worker.open(), /content="B"/);
    assert.match(await worker.get("js/app.js"), / B$/);
    site.offline = true;
    assert.match(await worker.open(), /content="A"/);           // bez sítě celá stará verze, ne směs
    assert.match(await worker.get("js/app.js"), / A$/);
});

test("nová verze platí i po uspání service workeru", async () => {
    const site = { build: "A" };
    const worker = await installed("A", site);
    site.build = "B";
    await worker.open();
    const woken = start("A", site, worker.stores);
    assert.match(await woken.get("js/views/search.js"), / B$/);
});

test("po výměně service workeru – jen nová mezipaměť, i s jazykem, který uživatel používal", async () => {
    const site = { build: "A" };
    const old = await installed("A", site);
    await old.get("js/i18n/cs.js");
    site.build = "B";
    const next = await installed("B", site, old.stores);
    assert.equal(next.stores.size, 1);
    await next.open();
    assert.match(await next.get("js/i18n/cs.js"), / B$/);
    assert.deepEqual(next.requests, [""]);
});

test("po zapnutí nové verze se to dozví otevřené stránky – i s číslem sestavení", async () => {
    const worker = await installed("B", { build: "B" });
    assert.equal(JSON.stringify(worker.messages), JSON.stringify([{ type: "update-available", build: "B" }]));
});

test("nasazení ještě není všude – instalace se staršími soubory selže a nic nerozbije", async () => {
    const site = { build: "A" };
    const old = await installed("A", site);
    await assert.rejects(start("B", site, old.stores).install());
    assert.match(await old.get("js/app.js"), / A$/);
    assert.equal(old.stores.size, 1);
});

test("offline – stránka i soubory z mezipaměti", async () => {
    const worker = await installed("A", { build: "A", offline: false });
    const offline = start("A", { build: "A", offline: true }, worker.stores);
    assert.match(await offline.open(), /content="A"/);
    assert.match(await offline.get("js/app.js"), / A$/);
});

test("místní vývoj (bez čísla sestavení) – vždy čerstvé soubory", async () => {
    const site = { build: "dev" };
    const worker = await installed("dev", site);
    await worker.get("js/app.js");
    assert.deepEqual(worker.requests, ["js/app.js"]);
});

test("seznam souborů je úplný – chybějící by se po vydání stahoval zvlášť", () => {
    const listed = new Set([...source.matchAll(/^\s+"([^"]+)",/gm)].map(([, path]) => path));
    const files = ["js/", "js/views/", "css/"].flatMap((dir) => readdirSync(new URL(dir, root))
        .filter((name) => /\.(js|css)$/.test(name)).map((name) => dir + name));
    assert.deepEqual(files.filter((file) => !listed.has(file)), []);
});

test("číslo sestavení mají service worker i všechny stránky stejné", () => {
    assert.match(source, /^const BUILD = "dev";/m);
    for (const page of ["index.html", "privacy.html", "terms.html"]) {
        assert.match(readFileSync(new URL(page, root), "utf8"), /<meta name="build" content="dev">/, page);
    }
});
