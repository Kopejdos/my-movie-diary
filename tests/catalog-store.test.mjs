// Katalog uložený v prohlížeči (V4.11): skládání dílů, první návštěva, změny na pozadí, úpravy v admin panelu.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const {
    createCatalog, mergeParts, universeRows, categoryRows, catalogItems, otherFilms, universeDetail, filmTitles,
} = await import(web("catalog-store.js"));

const film = (id, title, more = {}) => [id, title, more.original ?? title, more.date ?? "2001-01-01", 100, `/p${id}.jpg`, `/b${id}.jpg`, more.cs ?? null];
const item = (id, universe, tmdbId, order, more = {}) =>
    [id, universe, tmdbId, order, null, more.group ?? null, null, null, false, more.upcoming ?? false, null];
const SERVER = {
    collections: [
        { id: 1, slug: "matrix", name: "Matrix", description: "", color: "#0f0", kind: "series", sort_order: 1, cover_tmdb_id: 65, category_ids: [8, 7] },
        { id: 33, slug: "empty", name: "Empty", description: "", color: "#000", kind: "series", sort_order: 2, cover_tmdb_id: null, category_ids: [] },
    ],
    categories: [{ id: 7, slug: "scifi", name: "Sci-fi", color: "#111", sort_order: 1 }, { id: 8, slug: "action", name: "Action", color: "#222", sort_order: 2 }],
    texts: { matrix: { name: "Matrix CZ" } },
    i1: [item(10, 1, 65, 2, { group: "Phase 1" }), item(11, 1, 1, 1), item(12, 1, 999, 3)],
    f1: [film(1, "The Matrix", { cs: "Matrix" }), film(65, "Reloaded")],
    f2: [film(2, "Alone")],
};
const toParts = (data, version = "a") => new Map(Object.entries(data).map(([key, value]) => [key, { hash: `${key}-${version}`, data: value }]));
const answer = (data, version = "a", gone = []) => ({ changed: Object.fromEntries(toParts(data, version)), gone });

/** Katalog s falešným úložištěm a serverem; calls = co prohlížeč poslal, writes = co uložil. */
function setup({ stored = null, replies = [] } = {}) {
    const log = { calls: [], writes: [], updates: 0, time: 1_000_000 };
    log.catalog = createCatalog({
        read: async () => stored,
        write: async (change) => { log.writes.push(change); },
        sync: async (have) => {
            log.calls.push(have);
            const reply = replies.shift();
            if (reply instanceof Error) throw reply;
            return typeof reply === "function" ? reply() : reply ?? { changed: {}, gone: [] };
        },
        onUpdate: () => { log.updates++; },
        now: () => log.time,
    });
    return log;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("řádky ze dílů mají stejný tvar jako dotazy do databáze", () => {
    const parts = toParts(SERVER);
    const [matrix] = universeRows(parts);
    assert.equal(matrix.slug, "matrix");
    assert.equal(matrix.cover.poster_path, "/p65.jpg");
    assert.deepEqual(matrix.universe_categories, [{ category_id: 8 }, { category_id: 7 }]);
    assert.equal(universeRows(parts)[1].cover, null);
    assert.deepEqual(categoryRows(parts).map((c) => c.slug), ["scifi", "action"]);

    const items = catalogItems(parts);
    assert.deepEqual(items.map((i) => i.id), [10, 11]);              // film 999 v katalogu není
    assert.deepEqual(items[0], {
        id: 10, universe_id: 1, release_order: 2, story_order: null, group_label: "Phase 1", franchise: null, label: null,
        is_optional: false, is_upcoming: false, note: null,
        film: { tmdb_id: 65, title: "Reloaded", original_title: "Reloaded", release_date: "2001-01-01", runtime: 100, poster_path: "/p65.jpg", backdrop_path: "/b65.jpg" },
    });
    assert.deepEqual(otherFilms(parts).map((f) => f.tmdb_id), [2]);
    assert.deepEqual([...filmTitles(parts)], [[1, "Matrix"]]);
});

test("detail kolekce – položky podle pořadí, kategorie podle pořadí, neznámá adresa null", () => {
    const parts = toParts(SERVER);
    const detail = universeDetail(parts, "matrix");
    assert.deepEqual(detail.universe_items.map((i) => i.film.tmdb_id), [1, 65]);
    assert.deepEqual(detail.categories.map((c) => c.slug), ["scifi", "action"]);
    assert.deepEqual(universeDetail(parts, "empty").universe_items, []);
    assert.equal(universeDetail(parts, "nope"), null);
});

test("úprava vrácených řádků (překlad) nezmění uložené díly", () => {
    const parts = toParts(SERVER);
    universeRows(parts)[0].name = "Změna";
    catalogItems(parts)[0].group_label = "Fáze 1";
    categoryRows(parts)[0].name = "Změna";
    assert.equal(universeRows(parts)[0].name, "Matrix");
    assert.equal(catalogItems(parts)[0].group_label, "Phase 1");
    assert.equal(categoryRows(parts)[0].name, "Sci-fi");
    assert.equal(parts.get("f1").data[0][1], "The Matrix");
});

test("sloučení – změněné díly nahradí, zmizelé odebere, původní mapu nechá být", () => {
    const old = toParts(SERVER);
    const merged = mergeParts(old, answer({ f2: [film(2, "Renamed")] }, "b", ["i1"]));
    assert.equal(merged.get("f2").data[0][1], "Renamed");
    assert.equal(merged.has("i1"), false);
    assert.equal(old.get("f2").data[0][1], "Alone");
    assert.equal(old.has("i1"), true);
});

test("první návštěva – stored() nečeká, full() stáhne všechno a uloží", async () => {
    const log = setup({ replies: [answer(SERVER)] });
    assert.equal(await log.catalog.stored(), null);
    assert.equal(log.calls.length, 0);
    const parts = await log.catalog.full();
    assert.deepEqual(log.calls, [{}]);
    assert.equal(parts.size, 6);
    assert.equal(log.writes.length, 1);
    assert.equal(log.updates, 0);
    assert.equal(await log.catalog.stored(), parts);
});

test("další návštěva – uložený katalog hned, na pozadí se zeptá jen na změny", async () => {
    const log = setup({ stored: toParts(SERVER), replies: [answer({ f2: [film(2, "Renamed")] }, "b")] });
    const first = await log.catalog.stored();
    assert.equal(first.get("f2").data[0][1], "Alone");
    await settle();
    assert.equal(log.calls[0].f1, "f1-a");
    assert.equal(log.updates, 1);
    assert.deepEqual(Object.keys(log.writes[0].changed), ["f2"]);
    assert.equal((await log.catalog.stored()).get("f2").data[0][1], "Renamed");
    assert.equal(log.calls.length, 1);                      // podruhé až po pěti minutách
    log.time += 6 * 60_000;
    await log.catalog.stored();
    await settle();
    assert.equal(log.calls.length, 2);
    assert.equal(log.calls[1].f2, "f2-b");
    assert.equal(log.updates, 1);                           // beze změny se nic nepřekresluje
});

test("po úpravě v admin panelu se starý katalog nepoužije, dokud se nestáhnou změny", async () => {
    const log = setup({ stored: toParts(SERVER), replies: [undefined, answer({ f2: [film(2, "Edited")] }, "b")] });
    await log.catalog.stored();
    await settle();
    log.catalog.markEdited();
    assert.equal(await log.catalog.stored(), null);
    assert.equal((await log.catalog.full()).get("f2").data[0][1], "Edited");
    assert.ok(await log.catalog.stored());
});

test("úprava během stahování – stáhne se ještě jednou", async () => {
    const log = setup({ stored: toParts(SERVER) });
    await log.catalog.stored();
    await settle();
    log.catalog.markEdited();
    let edited = false;
    log.catalog.setSync(async () => {
        if (!edited) { edited = true; log.catalog.markEdited(); return { changed: {}, gone: [] }; }
        return answer({ f2: [film(2, "Second edit")] }, "c");
    });
    assert.equal((await log.catalog.full()).get("f2").data[0][1], "Second edit");
});

test("bez migrace nebo při výpadku – null, web použije původní dotazy; uložený katalog slouží dál", async () => {
    const empty = setup({ replies: [new Error("PGRST202")] });
    assert.equal(await empty.catalog.full(), null);
    const offline = setup({ stored: toParts(SERVER), replies: [new Error("offline")] });
    assert.ok(await offline.catalog.stored());
    await settle();
    assert.ok(await offline.catalog.full());
});

test("poškozené úložiště se bere jako prázdné", async () => {
    const log = setup({ stored: new Map([["f1", { hash: "x", data: [] }]]), replies: [answer(SERVER)] });
    assert.equal(await log.catalog.stored(), null);
    await log.catalog.full();
    assert.deepEqual(log.calls, [{}]);
});
