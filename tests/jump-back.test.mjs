// „Naskoč zpět“ (V4.8) – bodování, hranice a denní výběr.
import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PICKS, hiddenUntil, jumpBackScore, pickJumpBack, yearsSince } from "../web/js/jump-back.js";

const TODAY = "2026-12-24";
const score = (lastWatchedOn, count, favorite = false, inFavoriteCollection = false) =>
    jumpBackScore({ lastWatchedOn, count, favorite, inFavoriteCollection }, TODAY);

test("bod za každého celého půl roku, nejvýš 11", () => {
    // viděno 6× = 0 bodů za počet, zbývá jen čas
    const points = (date) => score(date, 6);
    assert.equal(points("2026-06-25"), 0);          // den před půl rokem
    assert.equal(points("2026-06-24"), 1);
    assert.equal(points("2025-12-24"), 2);
    assert.equal(points("2024-12-25"), 3);
    assert.equal(points("2024-12-24"), 4);
    assert.equal(points("2021-06-24"), 11);
    assert.equal(points("1999-01-01"), 11);
    assert.equal(points("2027-03-01"), 0);          // datum v budoucnu nic neubírá
});

test("body za počet zhlédnutí", () => {
    const points = [1, 2, 3, 4, 5, 6, 40].map((count) => score(TODAY, count));
    assert.deepEqual(points, [3, 2.5, 2, 1.5, 1, 0, 0]);
});

test("oblíbený film 4, oblíbená kolekce 2, „Viděno dřív“ jako dva roky", () => {
    assert.equal(score(TODAY, 1, true), 7);
    assert.equal(score(TODAY, 1, false, true), 5);
    assert.equal(score(null, 1), 7);
});

const film = (tmdb_id, release_date = "2000-01-01") => ({ tmdb_id, title: `Film ${tmdb_id}`, release_date });
const home = { id: 1, slug: "home", name: "Home", kind: "series" };

/** Podklady: films = { číslo: [naposledy, kolikrát] }. */
function data(films, { favorites = [], collections = [], hidden = [], members = {} } = {}) {
    const ids = Object.keys(films).map(Number);
    return {
        catalog: {
            filmById: new Map(ids.map((id) => [id, film(id)])),
            homeOf: new Map(ids.map((id) => [id, home])),
            itemsByUniverse: new Map(Object.entries(members).map(([id, list]) => [Number(id), list.map((f) => ({ film: film(f) }))])),
        },
        counts: new Map(ids.map((id) => [id, { lastWatchedOn: films[id][0], count: films[id][1] }])),
        favorites: { films: new Set(favorites), collections: new Set(collections) },
        hidden: new Set(hidden), today: TODAY, seed: "x",
    };
}
const picked = (input) => pickJumpBack(input).map((pick) => pick.film.tmdb_id).sort((a, b) => a - b);

test("kdy se film vrátí: příklady z plánu", () => {
    const both = { favorites: [1], collections: [5], members: { 5: [1] } };
    assert.deepEqual(picked(data({ 1: ["2025-12-24", 1] }, both)), [1]);                    // po roce
    assert.deepEqual(picked(data({ 1: ["2025-12-25", 1] }, both)), []);
    assert.deepEqual(picked(data({ 1: ["2024-12-24", 1] }, { favorites: [1] })), [1]);      // po dvou letech
    assert.deepEqual(picked(data({ 1: ["2024-12-25", 1] }, { favorites: [1] })), []);
    assert.deepEqual(picked(data({ 1: ["2022-12-24", 1] })), [1]);                          // po čtyřech letech
    assert.deepEqual(picked(data({ 1: ["2021-06-24", 9] })), [1]);                          // po pěti a půl
    assert.deepEqual(picked(data({ 1: [null, 1], 2: [null, 1] }, { favorites: [1] })), [1]); // „Viděno dřív“ jen s ❤
});

test("skrytý, nevydaný a neviděný film se nenabídne", () => {
    const films = { 1: ["2010-01-01", 1], 2: ["2010-01-01", 1] };
    assert.deepEqual(picked(data(films, { hidden: [1] })), [2]);
    const input = data(films);
    input.catalog.filmById.delete(2);               // katalog drží jen vydané filmy
    assert.deepEqual(picked(input), [1]);
    assert.deepEqual(picked(data({}, { favorites: [7] })), []);
});

const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, ["2010-01-01", 1]]));

test("nejvýš tři filmy, stejný den stejné, jiný den jiné", () => {
    const first = picked(data(many));
    assert.equal(first.length, MAX_PICKS);
    assert.deepEqual(picked(data(many)), first);
    const days = new Set(Array.from({ length: 10 }, (_, i) => picked({ ...data(many), seed: `den ${i}` }).join()));
    assert.ok(days.size > 5, `jen ${days.size} různých výběrů`);
});

test("„Teď ne“ vymění jen ten jeden film", () => {
    const before = pickJumpBack(data(many)).map((pick) => pick.film.tmdb_id);
    const after = pickJumpBack(data(many, { hidden: [before[1]] })).map((pick) => pick.film.tmdb_id);
    assert.deepEqual(after.slice(0, 2), [before[0], before[2]]);
    assert.ok(!before.includes(after[2]));
});

test("víc bodů = větší šance", () => {
    let strong = 0;
    for (let i = 0; i < 200; i++) {
        // film 1: 20 bodů, ostatní 11 bodů
        const films = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [n + 1, ["2022-12-24", 1]]));
        films[1] = ["2010-01-01", 1];
        const input = { ...data(films, { favorites: [1], collections: [5], members: { 5: [1] } }), seed: `den ${i}` };
        if (picked(input).includes(1)) strong++;
    }
    assert.ok(strong > 120, `silný film vybrán jen ${strong}× z 200`);       // rovná šance by byla 50×
    assert.ok(strong < 200, "slabší filmy musí dostat šanci taky");
});

test("kolik celých let od zhlédnutí", () => {
    assert.equal(yearsSince("2025-12-24", TODAY), 1);
    assert.equal(yearsSince("2020-12-25", TODAY), 5);
    assert.equal(yearsSince(null, TODAY), null);
});

test("„Teď ne“ platí 30 dní, i přes konec roku", () => {
    assert.equal(hiddenUntil("2026-12-24"), "2027-01-23");
    assert.equal(hiddenUntil("2026-03-28"), "2026-04-27");      // přechod na letní čas nic neposune
});
