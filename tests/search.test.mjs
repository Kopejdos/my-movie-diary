// Hledání (search.js): normalizace textu a pořadí výsledků.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { normalize, parseQuery, buildSearchIndex, searchFilms } = await import(web("search.js"));

test("normalize – diakritika, apostrofy, interpunkce", () => {
    assert.equal(normalize("Bram Stoker's Dracula"), "bram stokers dracula");
    assert.equal(normalize("Amélie"), "amelie");
    assert.equal(normalize("Spider-Man: No Way Home"), "spider man no way home");
    assert.equal(normalize("Fast & Furious"), "fast and furious");
    assert.equal(normalize(null), "");
});

test("prázdný dotaz = žádné hledání", () => {
    assert.equal(parseQuery("   "), null);
    assert.deepEqual(parseQuery("Alien 1979").tokens, ["alien", "1979"]);
});

const film = (tmdbId, title, date) => ({ tmdb_id: tmdbId, title, original_title: title, release_date: date, runtime: 100 });
const universe = { id: 1, slug: "alien", name: "Alien", sort_order: 1, description: "" };
const index = buildSearchIndex([universe], [
    { universe_id: 1, film: film(1, "Alien", "1979-05-25") },
    { universe_id: 1, film: film(2, "Aliens", "1986-07-18") },
    { universe_id: 1, film: film(3, "Alien³", "1992-05-22") },
    { universe_id: 1, film: film(4, "Spider-Man", "2002-05-03") },
]);
const titles = (query) => searchFilms(index, parseQuery(query)).map((r) => r.entry.film.title);

test("přesná shoda první, pak starší filmy dřív", () => {
    assert.deepEqual(titles("alien"), ["Alien", "Aliens", "Alien³"]);
});

test("slepený název a rok", () => {
    assert.deepEqual(titles("spiderman"), ["Spider-Man"]);
    assert.deepEqual(titles("1986"), ["Aliens"]);
    assert.deepEqual(titles("alien3"), ["Alien³"]);          // „³“ se normalizuje na „3“
});

test("přeložené názvy (V4.2.2) – cyrilice a hledání podle anglického názvu", () => {
    assert.equal(normalize("Чужий"), "чужии");                 // й → и + háček, který se zahodí
    assert.equal(normalize("Хрещений батько"), "хрещении батько");

    const translated = (tmdbId, title, english, date) => ({ ...film(tmdbId, title, date), original_title: english, title_en: english });
    const localIndex = buildSearchIndex([universe], [
        { universe_id: 1, film: translated(10, "Kmotr", "The Godfather", "1972-03-14") },
        { universe_id: 1, film: film(11, "The Godfather Part II", "1974-12-20") },
        { universe_id: 1, film: translated(12, "Чужий", "Alien", "1979-05-25") },
    ]);
    const found = (query) => searchFilms(localIndex, parseQuery(query)).map((r) => r.entry.film.title);
    assert.deepEqual(found("kmotr"), ["Kmotr"]);
    assert.deepEqual(found("godfather"), ["Kmotr", "The Godfather Part II"]);   // anglický název bez penalizace, pak rok
    assert.deepEqual(found("чужий"), ["Чужий"]);
    assert.deepEqual(found("alien"), ["Чужий"]);
});

// ---------------------------------------------------------------------
// V4.7 – překlepy, krátká slova, popisy
// ---------------------------------------------------------------------
const { similarNames, hasStrongMatch, searchCollections, includesText, descriptionSnippet } = await import(web("search.js"));

const names = buildSearchIndex([
    { id: 1, slug: "harry-potter", name: "Harry Potter", sort_order: 1, description: "" },
    { id: 2, slug: "tarantino", name: "Quentin Tarantino", sort_order: 2, description: "" },
], [
    { universe_id: 1, film: film(21, "Harry Potter and the Chamber of Secrets", "2002-11-13") },
    { universe_id: 1, film: film(20, "Harry Potter and the Philosopher's Stone", "2001-11-16") },
    { universe_id: 2, film: film(22, "Pulp Fiction", "1994-09-10") },
    { universe_id: 2, film: { ...film(23, "Počátek", "2010-07-15"), original_title: "Inception", title_en: "Inception" } },
    { universe_id: 2, film: film(24, "Batman", "1989-06-23") },
    { universe_id: 2, film: film(25, "Up", "2009-05-28") },
    { universe_id: 2, film: film(26, "Чужий", "1979-05-25") },
]);
const similar = (query) => {
    const found = similarNames(names, parseQuery(query));
    return [found.films.map((e) => e.film.tmdb_id), found.collections.map((u) => u.slug)];
};

test("překlep najde film i kolekci (V4.7)", () => {
    assert.deepEqual(similar("harry poter"), [[20, 21], ["harry-potter"]]);
    assert.deepEqual(similar("hary potter secrts"), [[21], []]);          // všechna slova musí sedět
    assert.deepEqual(similar("tarantyno"), [[], ["tarantino"]]);
    assert.deepEqual(similar("pulp fictoin"), [[22], []]);                // prohozená písmena = jedna chyba
    assert.deepEqual(similar("pocatke"), [[23], []]);
    assert.deepEqual(similar("incepton"), [[23], []]);                    // i podle anglického názvu
    assert.deepEqual(similar("чужии"), [[26], []]);
    assert.deepEqual(similar("harrypoter"), [[], ["harry-potter"]]);      // slepený název
});

test("podobné názvy: celý název před delším, i když je novější", () => {
    const godfather = buildSearchIndex([universe], [
        { universe_id: 1, film: film(30, "Death Kmoet Story", "1956-01-01") },
        { universe_id: 1, film: film(31, "Kmotr", "1972-01-01") },
        { universe_id: 1, film: film(32, "Kmotr II", "1974-01-01") },
    ]);
    assert.equal(similarNames(godfather, parseQuery("kmort")).films[0].film.tmdb_id, 31);
});

test("překlep: krátká slova, čísla a nesmysly se nehádají", () => {
    assert.deepEqual(similar("ap"), [[], []]);
    assert.deepEqual(similar("1988"), [[], []]);
    assert.deepEqual(similar("asdfgh"), [[], []]);
    assert.deepEqual(similar("batmen 1989"), [[24], []]);                 // rok musí sedět přesně
    assert.deepEqual(similar("batmen 1990"), [[], []]);
    assert.deepEqual(similarNames(names, null), { films: [], collections: [] });
});

test("podobné názvy se nabízejí, jen když není pořádná shoda", () => {
    const strong = (query) => hasStrongMatch(searchFilms(names, parseQuery(query)), searchCollections(names, parseQuery(query)));
    assert.equal(strong("harry po"), true);
    assert.equal(strong("inception"), true);
    assert.equal(strong("harry poter"), false);
    assert.equal(strong("atman"), false);                                 // jen uprostřed slova
});

test("krátké slovo se hledá jen od začátku slov, od 4 písmen i uvnitř", () => {
    const found = (query) => searchFilms(names, parseQuery(query)).map((r) => r.entry.film.title);
    assert.deepEqual(found("man"), []);
    assert.deepEqual(found("bat"), ["Batman"]);
    assert.deepEqual(found("atma"), ["Batman"]);

    assert.equal(includesText("Šepot srdce", "dc"), false);
    assert.equal(includesText("DC Liga supermazlíčků", "dc"), true);
    assert.equal(includesText("Šepot srdce", "srd"), true);
    assert.equal(includesText("Šepot srdce", "rdce"), true);
    assert.equal(includesText("cokoli", ""), true);
    assert.equal(includesText(null, "dc"), false);
});

test("úryvek popisu: okolí nalezeného slova, skloňování i diakritika", () => {
    const text = "Caleb pracuje jako programátor. ".repeat(6) + "Jeho úkolem je otestovat umělou inteligenci nové generace. " + "Na konci čeká překvapení. ".repeat(6);
    const parts = descriptionSnippet(text, "umělá inteligence");
    assert.deepEqual(parts.filter((p) => p.match).map((p) => p.text), ["umělou", "inteligenci"]);
    const whole = parts.map((p) => p.text).join("");
    assert.ok(whole.startsWith("…") && whole.endsWith("…") && whole.length <= 190, whole);

    const cut = descriptionSnippet(`${"slovo ".repeat(29)}konec. ${"další ".repeat(20)}`, "slovo").at(-2).text;
    assert.match(cut, /konec$/);                                          // bez tečky před třemi tečkami

    assert.equal(descriptionSnippet("Krátký popis.", "nic").map((p) => p.text).join(""), "Krátký popis.");
    assert.deepEqual(descriptionSnippet("", "nic"), []);
});
