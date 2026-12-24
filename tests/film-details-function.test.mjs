// Edge Function tmdb, akce film-details (V4.5): výběr údajů z TMDB, uložení a obnova.
// Funkce je v TypeScriptu – starší Node.js bez podpory typů test přeskočí (nasazení kvůli němu nespadne).
import "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { tables, writes } from "./stub-edge.mjs";

const skip = process.features.typescript ? false : "Node.js bez podpory TypeScriptu";
let handler;
let tmdbCalls = [];
let tmdbAnswer = () => ({});

if (!skip) {
    globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: () => "test" } };
    globalThis.fetch = async (url) => {
        tmdbCalls.push(String(url));
        const answer = tmdbAnswer();
        return new Response(JSON.stringify(answer ?? {}), { status: answer ? 200 : 404 });
    };
    await import("../supabase/functions/tmdb/index.ts");
}

const DAY = 86_400_000;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();
const MATRIX = {
    id: 603,
    genres: [{ id: 28, name: "Action" }, { id: 878, name: "Science Fiction" }],
    production_countries: [{ iso_3166_1: "US", name: "United States of America" }],
    production_companies: [{ id: 79, name: "Village Roadshow Pictures", logo_path: "/x.png", origin_country: "US" }],
    credits: {
        cast: [
            { id: 2975, name: "Laurence Fishburne", character: "Morpheus", profile_path: "/m.jpg", order: 1 },
            { id: 6384, name: "Keanu Reeves", character: "Neo", profile_path: null, order: 0 },
        ],
        crew: [
            { id: 9339, name: "Lilly Wachowski", job: "Director" },
            { id: 9339, name: "Lilly Wachowski", job: "Writer" },
            { id: 9339, name: "Lilly Wachowski", job: "Screenplay" },
            { id: 1, name: "Bill Pope", job: "Director of Photography" },
            { id: 2, name: "Don Davis", job: "Original Music Composer" },
            { id: 3, name: "Someone", job: "Catering" },
        ],
    },
};

async function call(id) {
    const response = await handler(new Request(`https://example.com/tmdb?action=film-details&id=${id}`));
    return { status: response.status, body: await response.json() };
}

function reset({ film = { tmdb_id: 603, release_date: "1999-03-31" }, saved = [], answer = MATRIX } = {}) {
    tables.films = film ? [film] : [];
    tables.film_details = saved;
    writes.length = 0;
    tmdbCalls = [];
    tmdbAnswer = () => answer;
}

test("první otevření – stáhne z TMDB, vybere jen potřebné a uloží", { skip }, async () => {
    reset();
    const { status, body } = await call(603);
    assert.equal(status, 200);
    const { fetched_at: fetchedAt, ...details } = body.details;
    assert.ok(Date.now() - Date.parse(fetchedAt) < 60_000);
    assert.deepEqual(details, {
        tmdb_id: 603,
        genres: [28, 878],
        countries: ["US"],
        studios: [{ id: 79, name: "Village Roadshow Pictures" }],
        actors: [
            { id: 6384, name: "Keanu Reeves", character: "Neo", photo: null },
            { id: 2975, name: "Laurence Fishburne", character: "Morpheus", photo: "/m.jpg" },
        ],
        crew: [
            { id: 9339, name: "Lilly Wachowski", role: "director" },
            { id: 9339, name: "Lilly Wachowski", role: "writer" },
            { id: 2, name: "Don Davis", role: "music" },
            { id: 1, name: "Bill Pope", role: "camera" },
        ],
    });
    assert.deepEqual(writes.map(([name]) => name), ["film_details"]);
    assert.ok(tmdbCalls[0].includes("append_to_response=credits"));
});

test("uložené údaje se vrátí bez dotazu na TMDB", { skip }, async () => {
    reset({ saved: [{ tmdb_id: 603, genres: [28], fetched_at: daysAgo(100) }] });
    const { body } = await call(603);
    assert.deepEqual(body.details.genres, [28]);
    assert.equal(tmdbCalls.length, 0);
});

test("obnova – vydaný film po 180 dnech, chystaný a bez data po 30", { skip }, async () => {
    const calls = async (releaseDate, age) => {
        reset({ film: { tmdb_id: 603, release_date: releaseDate }, saved: [{ tmdb_id: 603, fetched_at: daysAgo(age) }] });
        await call(603);
        return tmdbCalls.length;
    };
    assert.equal(await calls("1999-03-31", 170), 0);
    assert.equal(await calls("1999-03-31", 190), 1);
    assert.equal(await calls("2999-01-01", 20), 0);
    assert.equal(await calls("2999-01-01", 40), 1);
    assert.equal(await calls(null, 40), 1);
});

test("výpadek TMDB – vrátí starší uložené údaje", { skip }, async () => {
    reset({ saved: [{ tmdb_id: 603, genres: [28], fetched_at: daysAgo(400) }], answer: null });
    const { status, body } = await call(603);
    assert.equal(status, 200);
    assert.deepEqual(body.details.genres, [28]);
    assert.equal(writes.length, 0);
});

test("film mimo katalog a nesmyslné číslo – TMDB se nevolá", { skip }, async () => {
    reset({ film: null });
    assert.equal((await call(603)).status, 404);
    assert.equal((await call("abc")).status, 400);
    assert.equal(tmdbCalls.length, 0);
});

test("nejvýš 30 herců", { skip }, async () => {
    const cast = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, name: `Actor ${i}`, character: "", profile_path: null, order: i }));
    reset({ answer: { ...MATRIX, credits: { cast, crew: [] } } });
    const { body } = await call(603);
    assert.equal(body.details.actors.length, 30);
    assert.equal(body.details.actors[0].character, null);
});
