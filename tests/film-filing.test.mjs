// Edge Function admin – automatické řazení filmů do kolekcí osob a studií (V4.6).
// Funkce je v TypeScriptu – starší Node.js bez podpory typů test přeskočí (nasazení kvůli němu nespadne).
import "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tables, writes } from "./stub-edge.mjs";

const skip = process.features.typescript ? false : "Node.js bez podpory TypeScriptu";
let handler;
let tmdb = {};                      // cesta v TMDB → odpověď
let tmdbDown = false;
const tmdbCalls = [];

if (!skip) {
    globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: () => "test" } };
    globalThis.fetch = async (url) => {
        const path = new URL(url).pathname.replace("/3", "");
        tmdbCalls.push(path);
        if (tmdbDown) return new Response("{}", { status: 503 });
        return new Response(JSON.stringify(tmdb[path] ?? {}), { status: tmdb[path] ? 200 : 404 });
    };
    await import("../supabase/functions/admin/index.ts");
}

const NOLAN = { id: 525, name: "Christopher Nolan" };
const DICAPRIO = { id: 6193, name: "Leonardo DiCaprio" };
const JOEL = { id: 1223, name: "Joel Coen" };
const ETHAN = { id: 1224, name: "Ethan Coen" };
const WARNER = { id: 174, name: "Warner Bros. Pictures" };
const MARVEL = { id: 420, name: "Marvel Studios" };

/** Film v TMDB (odpověď /movie/<id>). */
function movie(id, title, date, { directors = [], cast = [], studios = [] } = {}) {
    tmdb[`/movie/${id}`] = {
        id, title, original_title: title, release_date: date, status: "Released", genres: [],
        production_companies: studios, production_countries: [],
        credits: { cast: cast.map((p, order) => ({ ...p, character: "", profile_path: null, order })), crew: directors.map((p) => ({ ...p, job: "Director" })) },
    };
}
const film = (id, title, date, filed = "2026-01-01") => ({ tmdb_id: id, title, release_date: date, poster_path: null, filed_at: filed });
const item = (universeId, tmdbId, order, group = null) => ({ id: universeId * 100 + order, universe_id: universeId, tmdb_id: tmdbId, release_order: order, group_label: group });
const source = (universeId, role, person, mode) => ({ id: universeId * 10 + person.id, universe_id: universeId, role, tmdb_id: person.id, name: person.name, mode });

function reset() {
    tmdb = {};
    tmdbDown = false;
    tmdbCalls.length = 0;
    writes.length = 0;
    for (const name of Object.keys(tables)) delete tables[name];
    Object.assign(tables, {
        profiles: [{ id: "admin", is_admin: true }], admin_log: [], admin_state: [], seed_removals: [], film_translations: [],
        film_details: [], film_request_items: [], collection_sources: [], collection_suggestions: [],
        universes: [
            { id: 1, slug: "christopher-nolan", name: "Christopher Nolan", kind: "director" },
            { id: 2, slug: "leonardo-dicaprio", name: "Leonardo DiCaprio", kind: "actor" },
            { id: 3, slug: "warner-bros", name: "Warner Bros.", kind: "studio" },
            { id: 4, slug: "mcu", name: "Marvel Cinematic Universe", kind: "series" },
        ],
        films: [film(10, "Memento", "2000-09-05"), film(11, "Tenet", "2020-08-22"), film(12, "Titanic", "1997-11-18")],
        universe_items: [item(1, 10, 1, "2000s"), item(1, 11, 2, "2020s"), item(2, 12, 1)],
    });
}

async function call(action, body = {}) {
    const response = await handler(new Request("https://example.com/admin", {
        method: "POST", headers: { authorization: "Bearer admin" }, body: JSON.stringify({ action, ...body }),
    }));
    return { status: response.status, body: await response.json() };
}
const itemsOf = (universeId) => tables.universe_items.filter((i) => i.universe_id === universeId).sort((a, b) => a.release_order - b.release_order);

test("nový film: režisér rovnou do správné dekády, herec a studio jen návrh", { skip }, async () => {
    reset();
    movie(20, "Inception", "2010-07-15", { directors: [NOLAN], cast: [DICAPRIO], studios: [WARNER] });
    tables.films.push(film(20, "Inception", "2010-07-15", null));
    tables.collection_sources.push(source(1, "director", NOLAN, "auto"), source(2, "actor", DICAPRIO, "suggest"), source(3, "studio", WARNER, "suggest"));

    const { status, body } = await call("filing");
    assert.equal(status, 200);
    assert.deepEqual(itemsOf(1).map((i) => [i.tmdb_id, i.release_order, i.group_label]), [[10, 1, "2000s"], [20, 2, "2010s"], [11, 3, "2020s"]]);
    assert.equal(itemsOf(1)[1].is_upcoming, false);
    assert.deepEqual(body.filed, [{ title: "Inception", universe: "Christopher Nolan" }]);
    assert.deepEqual(body.suggestions.map((s) => [s.universe.name, s.role, s.source_name, s.film.title]), [
        ["Leonardo DiCaprio", "actor", "Leonardo DiCaprio", "Inception"],
        ["Warner Bros.", "studio", "Warner Bros. Pictures", "Inception"],
    ]);
    assert.ok(tables.films.find((f) => f.tmdb_id === 20).filed_at);
    assert.equal(tables.admin_log[0].action, "auto-file");

    // podruhé už nic nového
    const again = await call("filing");
    assert.deepEqual(again.body.filed, []);
    assert.equal(again.body.suggestions.length, 2);
});

test("MCU je série, ale film Marvel Studios se přidá rovnou do poslední fáze a jako chystaný", { skip }, async () => {
    reset();
    tables.films.push(film(30, "Iron Man", "2008-04-30"), film(31, "Next Marvel", "2999-05-01", null));
    tables.universe_items.push(item(4, 30, 1, "Phase 6"));
    movie(31, "Next Marvel", "2999-05-01", { studios: [MARVEL] });
    tables.collection_sources.push(source(4, "studio", MARVEL, "auto"));
    await call("filing");
    const added = itemsOf(4)[1];
    assert.deepEqual([added.tmdb_id, added.group_label, added.is_upcoming], [31, "Phase 6", true]);
});

test("vedlejší role se nenavrhuje – jen prvních pět herců", { skip }, async () => {
    reset();
    const others = Array.from({ length: 5 }, (_, i) => ({ id: 900 + i, name: `Actor ${i}` }));
    movie(21, "Cameo", "2015-01-01", { cast: [...others, DICAPRIO] });
    tables.films.push(film(21, "Cameo", "2015-01-01", null));
    tables.collection_sources.push(source(2, "actor", DICAPRIO, "suggest"));
    const { body } = await call("filing");
    assert.equal(body.suggestions.length, 0);
    assert.ok(tables.films.find((f) => f.tmdb_id === 21).filed_at);
});

test("bez propojených kolekcí a při výpadku TMDB film ve frontě zůstane", { skip }, async () => {
    reset();
    tables.films.push(film(20, "Inception", "2010-07-15", null));
    await call("filing");
    assert.equal(tables.films.at(-1).filed_at, null);

    tables.collection_sources.push(source(1, "director", NOLAN, "auto"));
    tmdbDown = true;
    const { status, body } = await call("filing");
    assert.equal(status, 200);
    assert.equal(body.left, 1);
    assert.equal(tables.films.at(-1).filed_at, null);

    // film, který z TMDB zmizel, frontu neblokuje
    tmdbDown = false;
    await call("filing");
    assert.ok(tables.films.at(-1).filed_at);
});

test("před migrací panel jen řekne, že řazení není připravené", { skip }, async () => {
    reset();
    delete tables.collection_sources;
    const { status, body } = await call("filing");
    assert.equal(status, 200);
    assert.equal(body.ready, false);
});

test("návrh: přidat zařadí film, zahodit ho už nenabídne", { skip }, async () => {
    reset();
    tables.films.push(film(20, "Inception", "2010-07-15"), film(22, "Shutter Island", "2010-02-14"));
    tables.collection_suggestions.push(
        { id: 1, universe_id: 2, tmdb_id: 20, role: "actor", source_name: "Leonardo DiCaprio", status: "pending" },
        { id: 2, universe_id: 2, tmdb_id: 22, role: "actor", source_name: "Leonardo DiCaprio", status: "pending" });
    assert.deepEqual((await call("filing-decide", { ids: [1], add: true })).body, { decided: 1 });
    assert.deepEqual(itemsOf(2).map((i) => i.tmdb_id), [12, 20]);
    await call("filing-decide", { ids: [2], add: false });
    assert.deepEqual(tables.collection_suggestions.map((s) => s.status), ["added", "dismissed"]);

    movie(22, "Shutter Island", "2010-02-14", { cast: [DICAPRIO] });
    tables.films.at(-1).filed_at = null;
    tables.collection_sources.push(source(2, "actor", DICAPRIO, "auto"));
    await call("filing");
    assert.equal(itemsOf(2).length, 2);     // zahozený film se nepřidá ani v režimu auto
});

test("propojení: osoba podle filmů v kolekci, starší film jen návrh, odebraný film ne", { skip }, async () => {
    reset();
    movie(10, "Memento", "2000-09-05", { directors: [NOLAN] });
    movie(11, "Tenet", "2020-08-22", { directors: [NOLAN] });
    movie(12, "Titanic", "1997-11-18", { cast: [DICAPRIO] });
    tables.films.push(film(20, "Inception", "2010-07-15"), film(23, "Following", "1998-09-12"));
    tables.seed_removals.push({ id: 1, universe_slug: "christopher-nolan", tmdb_id: 23 });
    tmdb["/person/525/movie_credits"] = { cast: [], crew: [10, 11, 20, 23, 999].map((id) => ({ id, job: "Director" })) };
    tmdb["/person/6193/movie_credits"] = { cast: [{ id: 12, order: 0 }, { id: 20, order: 0 }, { id: 23, order: 9 }], crew: [] };

    const { body } = await call("link-collections");
    assert.deepEqual(body.linked.map((l) => [l.name, l.sources]), [["Christopher Nolan", ["Christopher Nolan"]], ["Leonardo DiCaprio", ["Leonardo DiCaprio"]]]);
    assert.equal(body.after, null);
    assert.deepEqual(tables.collection_sources.map((s) => [s.role, s.tmdb_id, s.mode]), [["director", 525, "auto"], ["actor", 6193, "suggest"]]);
    assert.deepEqual(tables.collection_suggestions.map((s) => [s.universe_id, s.tmdb_id]), [[1, 20], [2, 20]]);
    assert.equal(itemsOf(1).length, 2);     // nic se nepřidalo rovnou
});

test("propojení: dvojice má oba, jiné jméno v TMDB nevadí, nejasné studio se jen nabídne", { skip }, async () => {
    reset();
    tables.universes = [
        { id: 5, slug: "coens", name: "Joel & Ethan Coen", kind: "director" },
        { id: 6, slug: "inarritu", name: "Alejandro G. Iñárritu", kind: "director" },
        { id: 7, slug: "disney", name: "Disney Animation", kind: "studio" },
    ];
    tables.films = [];
    tables.universe_items = [];
    const add = (universeId, id, details) => {
        movie(id, `Film ${id}`, "2010-01-01", details);
        tables.films.push(film(id, `Film ${id}`, "2010-01-01"));
        tables.universe_items.push(item(universeId, id, id));
    };
    const inarritu = { id: 223, name: "Alejandro González Iñárritu" };
    [50, 51, 52].forEach((id) => add(5, id, { directors: id === 50 ? [JOEL] : [JOEL, ETHAN] }));
    [60, 61, 62].forEach((id) => add(6, id, { directors: [inarritu] }));
    [70, 71, 72].forEach((id) => add(7, id, { studios: [{ id: 3166, name: "Walt Disney Productions" }] }));
    for (const id of [1223, 1224, 223]) tmdb[`/person/${id}/movie_credits`] = { cast: [], crew: [] };

    const { body } = await call("link-collections");
    assert.deepEqual(body.linked.map((l) => l.sources), [["Joel Coen", "Ethan Coen"], ["Alejandro González Iñárritu"]]);
    assert.deepEqual(body.unsure.map((u) => [u.name, u.candidates.map((c) => [c.name, c.films])]), [["Disney Animation", [["Walt Disney Productions", 3]]]]);
});

test("zdroje kolekce: přidat (jméno z TMDB), přepnout, odebrat; cesta zdroj mít nemůže", { skip }, async () => {
    reset();
    tables.universes.push({ id: 9, slug: "path", name: "Path", kind: "path" });
    tmdb["/company/174"] = WARNER;
    const added = await call("source-add", { universe_id: 3, role: "studio", tmdb_id: 174 });
    assert.deepEqual([added.body.source.name, added.body.source.mode], ["Warner Bros. Pictures", "suggest"]);
    const id = added.body.source.id;
    await call("source-mode", { id, mode: "auto" });
    assert.equal((await call("collection-sources", { universe_id: 3 })).body[0].mode, "auto");
    await call("source-remove", { id });
    assert.equal((await call("collection-sources", { universe_id: 3 })).body.length, 0);
    assert.equal((await call("source-add", { universe_id: 9, role: "studio", tmdb_id: 174 })).status, 400);
    assert.equal((await call("source-mode", { id, mode: "nonsense" })).status, 400);
});

test("add-item: film z admin panelu se zařadí i k režisérovi a uloží si údaje pro stránku", { skip }, async () => {
    reset();
    movie(20, "Inception", "2010-07-15", { directors: [NOLAN], cast: [DICAPRIO] });
    tables.collection_sources.push(source(1, "director", NOLAN, "auto"));
    const { status, body } = await call("add-item", { universe_id: 2, tmdb_id: 20 });
    assert.equal(status, 200);
    assert.deepEqual(body.filed, [{ title: "Inception", universe: "Christopher Nolan" }]);
    assert.deepEqual(itemsOf(2).map((i) => i.tmdb_id), [12, 20]);
    assert.equal(tables.film_details[0].tmdb_id, 20);
    assert.equal(tmdbCalls.filter((path) => path === "/movie/20").length, 1);     // jeden dotaz na všechno
});

test("nepřihlášený nic nespustí", { skip }, async () => {
    reset();
    const response = await handler(new Request("https://example.com/admin", { method: "POST", body: JSON.stringify({ action: "filing" }) }));
    assert.equal(response.status, 401);
});
