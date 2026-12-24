// Hromadné doplnění katalogu z TMDB (V4.12.2): akce fill funkce tmdb a stav v admin panelu.
// Co je na řadě, řazení do kolekcí a práva řeší databáze (migrace 20261231100000_catalog_fill.sql).
// Funkce je v TypeScriptu – starší Node.js bez podpory typů její testy přeskočí.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { rpcs, tables } from "./stub-edge.mjs";

const { fillState } = await import(web("catalog-fill.js"));
const skip = process.features.typescript ? false : "Node.js bez podpory TypeScriptu";
let handler;
let tmdbCalls = [];
let answers = {};           // id filmu → detail nebo HTTP kód
let pages = {};             // číslo stránky → { results, total_pages } nebo HTTP kód
let found = [];
let saved = null;

if (!skip) {
    globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: () => "test" } };
    globalThis.fetch = async (raw) => {
        const url = new URL(raw);
        tmdbCalls.push(url);
        const answer = url.pathname.endsWith("/discover/movie") ? pages[url.searchParams.get("page")] : answers[url.pathname.split("/").pop()];
        return new Response(JSON.stringify(typeof answer === "object" ? answer : {}), { status: typeof answer === "object" ? 200 : answer ?? 404 });
    };
    await import("../supabase/functions/tmdb/index.ts");
}

const movie = (id, more = {}) => ({
    id, title: `Film ${id}`, original_title: `Film ${id}`, release_date: "2001-02-03", runtime: 99, adult: false,
    poster_path: "/p.jpg", backdrop_path: null, overview: "Story", original_language: "en", status: "Released",
    belongs_to_collection: null, genres: [{ id: 18, name: "Drama" }], production_countries: [], production_companies: [],
    credits: { cast: [], crew: [{ id: 77, name: "Director", job: "Director" }] }, videos: { results: [] },
    translations: { translations: [{ iso_639_1: "cs", iso_3166_1: "CZ", data: { title: `Česky ${id}`, overview: "Popis" } }] },
    keywords: { keywords: [] },
    ...more,
});

async function fill({ claim = { run: true, limit: 20, upcoming_only: false, scan: [] }, next = [], method = "POST" } = {}) {
    for (const name of ["films", "film_details", "film_translations"]) tables[name] = [];
    tmdbCalls = [];
    found = [];
    saved = null;
    rpcs.catalog_fill_claim = () => claim;
    rpcs.catalog_fill_found = (params) => { found.push(params); return null; };
    rpcs.catalog_fill_next = (params) => next.slice(0, params.p_limit).map((id) => (typeof id === "object" ? id : { tmdb_id: id, upcoming: false }));
    rpcs.catalog_fill_save = ({ p_results }) => { saved = p_results; return 1; };
    const response = await handler(new Request("https://example.com/tmdb?action=fill", { method }));
    return { status: response.status, body: await response.json() };
}
const statuses = () => Object.fromEntries(saved.map((r) => [r.id, r.reason ? `${r.status}: ${r.reason}` : r.status]));

test("doplnění uloží film s překlady a obsazením a předá ho k zařazení", { skip }, async () => {
    answers = { 1: movie(1) };
    const { status, body } = await fill({ next: [1] });
    assert.equal(status, 200);
    assert.deepEqual(body, { run: true, found: 0, added: 1, skipped: 0, failed: 0, filed: 1 });
    assert.equal(tables.films[0].title, "Film 1");
    assert.equal(tables.film_translations[0].title, "Česky 1");
    assert.deepEqual(tables.film_details[0].crew, [{ id: 77, name: "Director", role: "director" }]);
    assert.deepEqual(statuses(), { 1: "added" });
    assert.equal(tmdbCalls.length, 1);
});

test("nevhodné filmy se přeskočí: krátké, bez plakátu, erotika, zrušené, zmizelé", { skip }, async () => {
    answers = {
        1: movie(1, { runtime: 42 }), 2: movie(2, { poster_path: null }), 3: movie(3, { adult: true }),
        4: movie(4, { keywords: { keywords: [{ id: 1, name: "Softcore" }] } }), 5: movie(5, { status: "Canceled" }), 7: movie(7, { release_date: "2999-01-01" }),
    };
    const { body } = await fill({ next: [1, 2, 3, 4, 5, 6, 7] });
    assert.equal(body.skipped, 7);
    assert.deepEqual(statuses(), {
        1: "skipped: too short", 2: "skipped: no poster", 3: "skipped: adult", 4: "skipped: adult",
        5: "skipped: canceled", 6: "skipped: not on TMDB", 7: "skipped: not released",
    });
    assert.equal(tables.films.length, 0);
});

test("chystaný film smí být bez délky, ale musí být opravdu chystaný", { skip }, async () => {
    answers = { 1: movie(1, { release_date: "2999-01-01", runtime: 0, status: "Post Production" }), 2: movie(2) };
    await fill({ next: [{ tmdb_id: 1, upcoming: true }, { tmdb_id: 2, upcoming: true }] });
    assert.deepEqual(statuses(), { 1: "added", 2: "skipped: already released" });
});

test("výpadek TMDB: film zůstane ve frontě, ostatní se uloží", { skip }, async () => {
    answers = { 1: 500, 2: movie(2) };
    const { body } = await fill({ next: [1, 2] });
    assert.deepEqual([body.added, body.failed], [1, 1]);
    assert.equal(statuses()[1], "failed: TMDB 500");
    assert.deepEqual(tables.films.map((f) => f.tmdb_id), [2]);
});

test("hledání: každý zdroj má svoje podmínky, filmy bez plakátu se nezařadí do fronty", { skip }, async () => {
    pages = { 3: { total_pages: 900, results: [{ id: 5, title: "A", poster_path: "/a.jpg" }, { id: 6, title: "B", poster_path: null }] } };
    const sources = ["upcoming", "upcoming-czech", "czech", "slovak", "world-classic", "world"];
    const { body } = await fill({ claim: { run: true, limit: 20, upcoming_only: false, scan: sources.map((source) => ({ source, page: 3 })) } });
    assert.equal(body.found, 6);
    assert.deepEqual(found[0], { p_source: "upcoming", p_page: 3, p_total_pages: 900, p_films: [{ id: 5, title: "A" }] });
    const params = Object.fromEntries(tmdbCalls.map((url, i) => [sources[i], url.searchParams]));
    for (const source of sources) assert.equal(params[source].get("include_adult"), "false", source);
    assert.equal(params.czech.get("with_original_language"), "cs");
    assert.equal(params.slovak.get("with_original_language"), "sk");
    assert.equal(params["upcoming-czech"].get("with_original_language"), "cs");
    assert.equal(params.world.get("sort_by"), "vote_count.desc");
    assert.equal(params.world.get("with_runtime.gte"), "60");
    assert.equal(params["world-classic"].get("primary_release_date.lte"), "1999-12-31");
    const today = new Date().toISOString().slice(0, 10);
    assert.ok(params.upcoming.get("primary_release_date.gte") > today);
    assert.equal(params.upcoming.get("with_runtime.gte"), null);        // chystané filmy délku ještě nemají
    assert.equal(params.world.get("primary_release_date.lte"), today);
});

test("neznámý zdroj nebo výpadek hledání dávku nezastaví a stránka se zkusí znovu", { skip }, async () => {
    pages = { 1: 500 };
    answers = { 1: movie(1) };
    const { status, body } = await fill({ claim: { run: true, limit: 20, upcoming_only: false, scan: [{ source: "world", page: 1 }, { source: "x", page: 1 }] }, next: [1] });
    assert.equal(status, 200);
    assert.equal(body.added, 1);
    assert.equal(found.length, 0);
});

test("když databáze nic nechce, TMDB se nevolá; jiná metoda než POST neprojde", { skip }, async () => {
    assert.deepEqual((await fill({ claim: { run: false } })).body, { run: false });
    assert.equal((await fill({ method: "GET" })).status, 405);
    assert.equal(tmdbCalls.length, 0);
    assert.equal(saved, null);
});

test("stav v admin panelu: fáze, procenta a zbývající hodiny", () => {
    const base = { running: false, target: 12000, total: 4455, started_at: null, finished_at: null };
    assert.deepEqual(fillState(base), { phase: "idle", percent: 37, left: 7545, hours: 63 });
    assert.equal(fillState({ ...base, running: true, started_at: "x" }).phase, "running");
    assert.equal(fillState({ ...base, started_at: "x" }).phase, "paused");
    assert.deepEqual(fillState({ ...base, total: 12003, started_at: "x", finished_at: "x" }), { phase: "done", percent: 100, left: 0, hours: 0 });
});
