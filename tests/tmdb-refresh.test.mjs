// Obnova dat z TMDB (V4.10): akce refresh funkce tmdb a stav obnovy v admin panelu.
// Funkce je v TypeScriptu – starší Node.js bez podpory typů její testy přeskočí.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { rpcs, tables, writes } from "./stub-edge.mjs";

const { refreshState } = await import(web("tmdb-refresh.js"));
const skip = process.features.typescript ? false : "Node.js bez podpory TypeScriptu";
let handler;
let tmdbCalls = [];
let answers = {};
let copied = [];

if (!skip) {
    globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: () => "test" } };
    globalThis.fetch = async (url) => {
        tmdbCalls.push(String(url));
        const answer = answers[new URL(url).pathname.split("/").pop()];
        return new Response(JSON.stringify(answer?.id ? answer : {}), { status: answer?.id ? 200 : answer ?? 404 });
    };
    await import("../supabase/functions/tmdb/index.ts");
}

const OLD = "2026-11-05T01:50:20.904+00:00";
const movie = (id, more = {}) => ({
    id, title: `New ${id}`, original_title: `Original ${id}`, release_date: "2001-02-03", runtime: 99,
    poster_path: "/new.jpg", backdrop_path: "/b.jpg", overview: "New story", original_language: "en", status: "Released",
    belongs_to_collection: null, genres: [{ id: 28, name: "Action" }], production_countries: [], production_companies: [],
    credits: { cast: [], crew: [] }, videos: { results: [] },
    translations: { translations: [{ iso_639_1: "cs", iso_3166_1: "CZ", data: { title: `Nový ${id}`, overview: "Nový popis" } }] },
    ...more,
});

function reset({ films = [], due, others = [] }) {
    tables.films = films.map((id) => ({ tmdb_id: id, title: `Old ${id}`, updated_at: OLD, filed_at: OLD, tmdb_missing_at: null, refresh_checked_at: null }));
    tables.film_details = [];
    tables.film_translations = [];
    tables.film_request_items = others.map((id) => ({ id, tmdb_id: id, title: `Old ${id}`, poster_path: "/old.jpg", refreshed_at: OLD }));
    tables.series_updates = [];
    rpcs.tmdb_refresh_due = () => due ?? [...films.map((id) => ({ tmdb_id: id, in_catalog: true })), ...others.map((id) => ({ tmdb_id: id, in_catalog: false }))];
    rpcs.tmdb_refresh_copies = ({ p_ids }) => { copied.push(...p_ids); return null; };
    writes.length = 0;
    tmdbCalls = [];
    copied = [];
}

async function refresh(method = "POST") {
    const response = await handler(new Request("https://example.com/tmdb?action=refresh", { method }));
    return { status: response.status, body: await response.json() };
}
const isNow = (iso) => Date.now() - Date.parse(iso) < 60_000;

test("obnova přepíše údaje, překlady i obsazení jedním dotazem na film", { skip }, async () => {
    reset({ films: [1] });
    answers = { 1: movie(1) };
    const { status, body } = await refresh();
    assert.equal(status, 200);
    assert.deepEqual(body, { refreshed: 1, missing: 0, failed: 0 });
    assert.equal(tmdbCalls.length, 1);
    const [film] = tables.films;
    assert.equal(film.title, "New 1");
    assert.equal(film.poster_path, "/new.jpg");
    assert.ok(isNow(film.updated_at) && isNow(film.refresh_checked_at));
    assert.equal(film.filed_at, OLD);                       // zařazení do kolekcí se nemění
    assert.equal(tables.film_translations[0].title, "Nový 1");
    assert.deepEqual(tables.film_details[0].genres, [28]);
    assert.deepEqual(copied, [1]);
});

test("překlad, který TMDB už nemá, se smaže – jiné jazyky a filmy zůstanou", { skip }, async () => {
    reset({ films: [1] });
    tables.film_translations = [
        { tmdb_id: 1, lang: "cs", title: "Starý" }, { tmdb_id: 1, lang: "de", title: "Alt" }, { tmdb_id: 2, lang: "de", title: "Anderer" },
    ];
    answers = { 1: movie(1) };
    await refresh();
    assert.deepEqual(tables.film_translations.map((t) => [t.tmdb_id, t.lang, t.title]), [[1, "cs", "Nový 1"], [2, "de", "Anderer"]]);
});

test("film, který z TMDB zmizel, zůstane a jen se označí", { skip }, async () => {
    reset({ films: [1, 2] });
    answers = { 2: movie(2) };
    const { body } = await refresh();
    assert.deepEqual(body, { refreshed: 1, missing: 1, failed: 0 });
    const film = tables.films.find((f) => f.tmdb_id === 1);
    assert.equal(film.title, "Old 1");
    assert.equal(film.updated_at, OLD);
    assert.ok(isNow(film.tmdb_missing_at) && isNow(film.refresh_checked_at));
});

test("film, který se do TMDB vrátil, už není označený jako zmizelý", { skip }, async () => {
    reset({ films: [1] });
    tables.films[0].tmdb_missing_at = OLD;
    answers = { 1: movie(1) };
    await refresh();
    assert.equal(tables.films[0].tmdb_missing_at, null);
});

test("výpadek TMDB – nic se nezmění a film zůstane na řadě", { skip }, async () => {
    reset({ films: [1] });
    answers = { 1: 500 };
    const { status, body } = await refresh();
    assert.equal(status, 200);
    assert.deepEqual(body, { refreshed: 0, missing: 0, failed: 1 });
    assert.equal(writes.length, 0);
});

test("požadavky a nabídky dílů mimo katalog – nové údaje, u zmizelých pryč plakát", { skip }, async () => {
    reset({ others: [7, 8] });
    tables.series_updates = [{ id: 1, tmdb_id: 7, title: "Old 7", poster_path: "/old.jpg", refreshed_at: OLD }];
    answers = { 7: movie(7) };
    const { body } = await refresh();
    assert.deepEqual(body, { refreshed: 1, missing: 1, failed: 0 });
    const [seven, eight] = tables.film_request_items;
    assert.deepEqual([seven.title, seven.poster_path], ["New 7", "/new.jpg"]);
    assert.equal(tables.series_updates[0].title, "New 7");
    assert.deepEqual([eight.title, eight.poster_path], ["Old 8", null]);
    assert.ok(isNow(seven.refreshed_at) && isNow(eight.refreshed_at));
    assert.equal(tables.films.length, 0);
});

test("nic není na řadě – TMDB se nevolá; jiná metoda než POST neprojde", { skip }, async () => {
    reset({ films: [1], due: [] });
    assert.deepEqual((await refresh()).body, { refreshed: 0, missing: 0, failed: 0 });
    assert.equal((await refresh("GET")).status, 405);
    assert.equal(tmdbCalls.length, 0);
});

test("stav v admin panelu: v pořádku, opožděná, blízko limitu TMDB", () => {
    const now = Date.parse("2027-01-10T00:00:00Z");
    const daysAgo = (n) => new Date(now - n * 86_400_000).toISOString();
    assert.deepEqual(refreshState(daysAgo(39), now), { days: 39, level: "ok" });
    assert.deepEqual(refreshState(daysAgo(44), now), { days: 44, level: "ok" });
    assert.deepEqual(refreshState(daysAgo(50), now), { days: 50, level: "late" });
    assert.deepEqual(refreshState(daysAgo(150), now), { days: 150, level: "danger" });
    assert.deepEqual(refreshState(null, now), { days: 0, level: "ok" });
});
