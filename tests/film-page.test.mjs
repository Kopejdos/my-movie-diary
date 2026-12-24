// Stránka filmu (V4.5): číslo z adresy, žánry a země, štáb, kolekce osob, data zhlédnutí.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const {
    parseFilmId, needsDetailsLookup, genreNames, countryNames, crewGroups, collectionForPerson,
    sortWatches, watchDateProblem, GENRE_IDS,
} = await import(web("film-page-data.js"));
const { TEXTS } = await import(web("texts.js"));

test("číslo filmu z adresy", () => {
    assert.equal(parseFilmId("603"), 603);
    for (const bad of ["", "0", "-5", "12abc", "1.5", "99999999999", undefined]) assert.equal(parseFilmId(bad), null, String(bad));
});

test("dotažení údajů – chybějící, vydaný po 180 dnech, chystaný po 30", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    const at = (days) => ({ fetched_at: new Date(now - days * 86_400_000).toISOString() });
    const released = { release_date: "1999-03-31" };
    const upcoming = { release_date: "2027-05-01" };
    assert.equal(needsDetailsLookup(null, released, now), true);
    assert.equal(needsDetailsLookup(at(170), released, now), false);
    assert.equal(needsDetailsLookup(at(190), released, now), true);
    assert.equal(needsDetailsLookup(at(20), upcoming, now), false);
    assert.equal(needsDetailsLookup(at(40), upcoming, now), true);
    assert.equal(needsDetailsLookup(at(40), { release_date: null }, now), true);
});

test("žánry – názvy z textů, neznámý žánr se vynechá", () => {
    assert.deepEqual(genreNames([878, 28, 1]), ["Science Fiction", "Action"]);
    assert.deepEqual(genreNames(undefined), []);
    assert.deepEqual(GENRE_IDS.filter((id) => !TEXTS[`genre_${id}`]), []);
});

test("země – i zaniklé, které prohlížeč nezná nebo přejmenuje", () => {
    assert.deepEqual(countryNames(["US", "CZ"]), ["United States", "Czechia"]);
    assert.deepEqual(countryNames(["XC", "SU", "XG", "YU"]), ["Czechoslovakia", "Soviet Union", "East Germany", "Yugoslavia"]);
    assert.deepEqual(countryNames(["XX1", "ZZZZ", null]), []);
    assert.deepEqual(countryNames(undefined), []);
});

test("štáb – skupiny v pevném pořadí, prázdné se vynechají", () => {
    const crew = [
        { id: 1, name: "Bill Pope", role: "camera" },
        { id: 2, name: "Lana", role: "director" },
        { id: 3, name: "Lilly", role: "director" },
    ];
    assert.deepEqual(crewGroups(crew).map((g) => [g.role, g.people.map((p) => p.name)]),
        [["director", ["Lana", "Lilly"]], ["camera", ["Bill Pope"]]]);
    assert.deepEqual(crewGroups(undefined), []);
});

test("kolekce osoby – podle jména bez diakritiky, série se nepočítá", () => {
    const universes = [
        { slug: "rocky", name: "Rocky", kind: "series" },
        { slug: "milos-forman", name: "Miloš Forman", kind: "director" },
        { slug: "wachowski", name: "Wachowští", name_en: "The Wachowskis", kind: "director" },
        { slug: "jim-carrey", name: "Jim Carrey", kind: "genre" },
    ];
    assert.equal(collectionForPerson("Milos Forman", universes)?.slug, "milos-forman");
    assert.equal(collectionForPerson("The Wachowskis", universes)?.slug, "wachowski");
    assert.equal(collectionForPerson("Jim Carrey", universes)?.slug, "jim-carrey");
    assert.equal(collectionForPerson("Rocky", universes), null);
    assert.equal(collectionForPerson("Nobody", universes), null);
});

test("zhlédnutí – nejnovější nahoře, bez data až na konci", () => {
    const rows = [
        { id: 1, watched_on: "2026-01-05", seen_before: false },
        { id: 2, watched_on: "2026-12-01", seen_before: true },
        { id: 3, watched_on: "2026-03-01", seen_before: false },
        { id: 4, watched_on: "2026-03-01", seen_before: false },
    ];
    assert.deepEqual(sortWatches(rows).map((r) => r.id), [4, 3, 1, 2]);
    assert.deepEqual(rows.map((r) => r.id), [1, 2, 3, 4]);        // původní pole se nemění
});

test("datum zhlédnutí – ne prázdné, neexistující ani v budoucnu", () => {
    const today = "2026-12-24";
    assert.equal(watchDateProblem("2026-12-24", today), null);
    assert.equal(watchDateProblem("1999-04-01", today), null);
    assert.equal(watchDateProblem("", today), "invalid");
    assert.equal(watchDateProblem("2026-02-31", today), "invalid");
    assert.equal(watchDateProblem("0026-02-01", today), "invalid");
    assert.equal(watchDateProblem("2026-12-25", today), "future");
});
