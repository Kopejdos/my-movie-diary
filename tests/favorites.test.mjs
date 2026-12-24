// Oblíbené (V4.8): co mají v oblíbených oba (porovnání s přítelem).
import { web } from "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { sharedFavorites } = await import(web("compare.js"));

test("společné oblíbené: jen to, co mají oba, v pořadí toho druhého", () => {
    const universes = [{ id: 1, name: "Star Wars" }, { id: 2, name: "Pixar" }, { id: 3, name: "Bond" }];
    const film = (id) => ({ tmdb_id: id, film: { title: `Film ${id}`, poster_path: null } });
    const mine = { films: new Set([10, 11, 12]), collections: new Set([1, 3]) };
    const theirs = { films: [film(12), film(99), film(10)], collections: [3, 2, 1] };
    const shared = sharedFavorites(mine, theirs, universes);
    assert.deepEqual(shared.films.map((f) => [f.tmdb_id, f.title]), [[12, "Film 12"], [10, "Film 10"]]);
    assert.deepEqual(shared.collections.map((u) => u.name), ["Bond", "Star Wars"]);
});

test("společné oblíbené: bez dat a s kolekcí, která v katalogu není", () => {
    const nothing = { films: [], collections: [] };
    assert.deepEqual(sharedFavorites(null, { films: [], collections: [1] }, []), nothing);
    assert.deepEqual(sharedFavorites({ films: new Set([1]), collections: new Set([1]) }, null, []), nothing);
    assert.deepEqual(sharedFavorites({ films: new Set(), collections: new Set([7]) }, { films: [], collections: [7] }, []), nothing);
});
