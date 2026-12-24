// Filmy bez kolekce a kolekce herců na webu, logika panelu řazení (V4.6).
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { groupSuggestions, builderSource } = await import(web("filing.js"));
const { comingSoonEntries } = await import(web("data.js"));
const { filterComingSoon, soonFacets } = await import(web("soon-filter.js"));
const { buildCatalog, pickToday } = await import(web("today.js"));
const { computeAchievements } = await import(web("achievements.js"));

test("návrhy se seskupí po kolekcích, nejvíc návrhů první", () => {
    const nolan = { slug: "nolan", name: "Nolan" };
    const a24 = { slug: "a24", name: "A24" };
    const s = (id, universe_id, universe) => ({ id, universe_id, universe, film: { title: `F${id}` } });
    const groups = groupSuggestions([s(1, 1, nolan), s(2, 2, a24), s(3, 1, nolan), { id: 4, universe_id: 3, universe: null, film: null }]);
    assert.deepEqual(groups.map((g) => [g.universe.name, g.items.map((i) => i.id)]), [["Nolan", [1, 3]], ["A24", [2]]]);
});

test("stavitel: zdroj jen když typ kolekce odpovídá výběru", () => {
    const picked = { id: 7 };
    assert.deepEqual(builderSource({ source: "person", kind: "actor", role: "acting", picked }), { role: "actor", tmdb_id: 7 });
    assert.deepEqual(builderSource({ source: "person", kind: "director", role: "directing", picked }), { role: "director", tmdb_id: 7 });
    assert.deepEqual(builderSource({ source: "studio", kind: "studio", role: "", picked }), { role: "studio", tmdb_id: 7 });
    assert.equal(builderSource({ source: "person", kind: "director", role: "acting", picked }), null);
    assert.equal(builderSource({ source: "two", kind: "actor", role: "acting", picked }), null);
    assert.equal(builderSource({ source: "studio", kind: "series", role: "", picked }), null);
    assert.equal(builderSource({ source: "studio", kind: "studio", role: "", picked: null }), null);
});

const soonYear = new Date().getFullYear() + 1;
const universe = { id: 1, name: "Alien", kind: "series", sort_order: 1, categoryIds: [5] };
const alien = { tmdb_id: 1, title: "Alien 9", release_date: `${soonYear}-05-01` };
const solo = { tmdb_id: 2, title: "Solo Film", release_date: `${soonYear}-02-01` };

test("Coming soon: chystaný film bez kolekce tam je, vydaný ne, bez data ano", () => {
    const entries = comingSoonEntries([universe], [{ universe_id: 1, film: alien }],
        [solo, { tmdb_id: 3, title: "Old", release_date: "1999-01-01" }, { tmdb_id: 4, title: "Undated", release_date: null }]);
    assert.deepEqual(entries.map((e) => [e.film.title, e.universes.length]), [["Solo Film", 0], ["Alien 9", 1], ["Undated", 0]]);

    // bez filtru a v hledání je vidět, ve druhu ani žánru kolekcí být nemůže
    const titles = (options) => filterComingSoon(entries, options).map((e) => e.film.title);
    assert.deepEqual(titles({}), ["Solo Film", "Alien 9", "Undated"]);
    assert.deepEqual(titles({ query: "solo" }), ["Solo Film"]);
    assert.deepEqual(titles({ kind: "series" }), ["Alien 9"]);
    assert.deepEqual(titles({ categoryId: 5 }), ["Alien 9"]);
    const facets = soonFacets(entries, {}, ["series"], [{ id: 5 }]);
    assert.deepEqual([facets.all, facets.allCategories, facets.kinds.get("series")], [3, 3, 1]);
});

test("Co dneska: z watchlistu jde nabídnout i film bez kolekce", () => {
    const film = { tmdb_id: 9, title: "Indie", release_date: "2015-01-01" };
    const catalog = buildCatalog([], [], "2026-12-24", [film, { tmdb_id: 10, title: "Later", release_date: "2999-01-01" }]);
    const picks = pickToday({ catalog, counts: new Map(), watchlist: new Set([9, 10]), categories: [], seed: "x" });
    assert.equal(picks.watchlist.film, film);
    assert.equal(picks.watchlist.universe, null);
    assert.equal(picks.next, null);
});

test("Starstruck: dokončené kolekce herců; bez nich se karta neukáže", () => {
    const base = {
        universes: [{ id: 1, slug: "dicaprio", name: "Leonardo DiCaprio", kind: "actor" }],
        items: [{ universe_id: 1, tmdb_id: 1 }], categories: [], links: [],
    };
    const watches = [{ tmdb_id: 1, watched_on: "2026-01-01", film: { title: "A", runtime: 100 } }];
    const card = computeAchievements({ ...base, watches }).cards.find((c) => c.key === "starstruck");
    assert.equal(card.value, 1);
    assert.deepEqual(card.tiers.map((t) => t.threshold), [1]);
    const series = { ...base, universes: [{ ...base.universes[0], kind: "series" }] };
    assert.equal(computeAchievements({ ...series, watches }).cards.find((c) => c.key === "starstruck"), undefined);
});
