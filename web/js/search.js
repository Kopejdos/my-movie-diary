// Vyhledávání filmů a kolekcí – čistá logika, nic nevykresluje.

import { isUpcoming, inComingSoonWindow } from "./data.js";
// Hledá se v prohlížeči nad načteným seznamem (stovky filmů = okamžitě),
// databáze se při psaní neptá.

/** Nejvíc zobrazených filmů – víc výsledků chce upřesnit dotaz. */
export const MAX_FILM_RESULTS = 60;

/** Nejvíc zobrazených kolekcí. */
export const MAX_COLLECTION_RESULTS = 6;

/** Kolik podobných filmů nabídne „Možná jsi myslel…“ (V4.7). */
export const MAX_SIMILAR_FILMS = 12;

/** Od kolika písmen se slovo hledá i uprostřed jiného (V4.7) – „ice“ by jinak našlo přes sto filmů. */
const INSIDE_WORD_MIN = 4;

/** Skóre, od kterého jde o pořádnou shodu (celá slova nebo jejich začátky, i v původním názvu). */
const STRONG_SCORE = 55;

/**
 * Text pro porovnávání: malá písmena, bez diakritiky a interpunkce.
 * "Bram Stoker's Dracula" → "bram stokers dracula", "Amélie" → "amelie",
 * "Spider-Man: No Way Home" → "spider man no way home".
 */
export function normalize(text) {
    return (text ?? "")
        .normalize("NFKD")                     // rozloží „é“ na „e“ + čárku, „³“ na „3“
        .replace(/[\u0300-\u036f]/g, "")       // čárky a háčky pryč
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/['’`]/g, "")                 // apostrof slovo nedělí (stoker's → stokers)
        .replace(/[^\p{L}\p{N}]+/gu, " ")      // písmena všech abeced (i cyrilice – V4.2.2) a číslice
        .trim();
}

/**
 * Připravený text k porovnání: slova a „slepená“ podoba bez mezer
 * (díky ní „spiderman“ najde „Spider-Man“ a „wall e“ najde „WALL·E“).
 */
function prepare(text) {
    const normalized = normalize(text);
    return {
        normalized,
        words: normalized === "" ? [] : normalized.split(" "),
        compact: normalized.replace(/ /g, ""),
    };
}

/**
 * Skóre shody textu s dotazem (0 = neodpovídá).
 * Každé slovo dotazu musí sedět: začátek některého slova, rok filmu,
 * nebo (od INSIDE_WORD_MIN znaků) část slepeného názvu.
 */
function scoreText(target, query, year) {
    if (target.normalized === "") return 0;

    let allPrefix = true;
    for (const token of query.tokens) {
        if (target.words.some((word) => word.startsWith(token))) continue;
        if (year && token === year) continue;
        if (token.length >= INSIDE_WORD_MIN && target.compact.includes(token)) {
            allPrefix = false;
            continue;
        }
        return 0;
    }

    // Pořadí dotazu bez roku – „alien 1979“ se porovná jako „alien“
    const text = query.tokens.filter((t) => !(year && t === year)).join(" ");
    if (text !== "" && target.normalized === text) return 100;          // přesná shoda
    if (text !== "" && target.normalized.startsWith(text)) return 80;   // název tak začíná
    if (target.compact === query.compact) return 90;                     // „spiderman“ = „Spider-Man“
    return allPrefix ? 60 : 40;
}

/**
 * Obsahuje text hledaný výraz? Krátký výraz jen na začátku slova („dc“ nenajde „srdce“),
 * delší kdekoli. Pro jednoduché filtry (admin panel, Coming soon).
 */
export function includesText(text, query) {
    const needle = normalize(query);
    if (needle === "") return true;
    const haystack = ` ${normalize(text)}`;
    return haystack.includes(needle.length < INSIDE_WORD_MIN ? ` ${needle}` : needle);
}

/** Rozloží dotaz na slova. Prázdný dotaz → null. */
export function parseQuery(raw) {
    const normalized = normalize(raw);
    if (normalized === "") return null;
    return { normalized, tokens: normalized.split(" "), compact: normalized.replace(/ /g, "") };
}

/** Anglický název přeloženého filmu (V4.2.2) – najde se i podle něj; jinak null. */
function englishOf(film) {
    return film.title_en && film.title_en !== film.title ? prepare(film.title_en) : null;
}

/** Původní název, když se liší od zobrazeného i anglického (ten má vlastní, silnější shodu). */
function originalOf(film) {
    return film.original_title && film.original_title !== film.title && film.original_title !== film.title_en
        ? prepare(film.original_title)
        : null;
}

/**
 * Index pro hledání z načtených dat.
 * universes: kolekce (fetchUniverses), items: řádky universe_items s filmem.
 * Film ve více kolekcích je v indexu jednou a nese seznam kolekcí.
 * Chystaný film (Coming soon, V3.3) má upcoming = true – najde se, ale nejde označit jako viděný.
 * otherFilms: filmy mimo kolekce (V3.5.1) – v indexu s prázdným seznamem kolekcí a other = true.
 */
export function buildSearchIndex(universes, items, otherFilms = []) {
    const universeById = new Map(universes.map((u) => [u.id, u]));
    const films = new Map();
    const groups = new Map();       // "universe_id|série" → skupina uvnitř kolekce (V3.0.1)

    for (const item of items) {
        const film = item.film;
        const universe = universeById.get(item.universe_id);
        if (!film || !universe) continue;
        const upcoming = isUpcoming(item);
        if (upcoming && !inComingSoonWindow(film)) continue;     // za hranicí Coming soon se neukazuje

        if (item.franchise && !upcoming) {
            const key = `${universe.id}|${item.franchise}`;
            const group = groups.get(key) ?? { universe, franchise: item.franchise, name: prepare(item.franchise), count: 0 };
            group.count += 1;
            groups.set(key, group);
        }

        let entry = films.get(film.tmdb_id);
        if (!entry) {
            entry = {
                film,
                year: film.release_date ? film.release_date.slice(0, 4) : "",
                title: prepare(film.title),
                original: originalOf(film),
                english: englishOf(film),
                universes: [],
                upcoming,
            };
            films.set(film.tmdb_id, entry);
        }
        // Vydaný aspoň v jedné kolekci = vydaný (jiná kolekce mohla být importovaná dřív)
        if (!upcoming) entry.upcoming = false;
        if (!entry.universes.includes(universe)) entry.universes.push(universe);
    }
    for (const entry of films.values()) {
        entry.universes.sort((a, b) => a.sort_order - b.sort_order);
    }
    // Filmy mimo kolekce (V3.5.1) – najdou se a jdou zapsat, jen nemají kolekci (other = true)
    for (const film of otherFilms) {
        if (films.has(film.tmdb_id)) continue;
        const upcoming = isUpcoming({ film, is_upcoming: false });
        films.set(film.tmdb_id, {
            film,
            year: film.release_date ? film.release_date.slice(0, 4) : "",
            title: prepare(film.title),
            original: originalOf(film),
            english: englishOf(film),
            universes: [],
            upcoming,
            other: true,
        });
    }

    return {
        films: [...films.values()],
        groups: [...groups.values()],
        collections: universes.map((universe) => ({
            universe,
            name: prepare(universe.name),
            english: universe.name_en ? prepare(universe.name_en) : null,     // V4.2.2
            slug: prepare(universe.slug),
            description: prepare(universe.description),
        })),
    };
}

/**
 * Najde filmy: [{ entry, score }] od nejlepší shody.
 * Stejné skóre → starší film dřív (série se pak řadí přirozeně: Alien, Aliens, Alien 3…).
 */
export function searchFilms(index, query) {
    if (!query) return [];
    const results = [];
    for (const entry of index.films) {
        // Rok ve dotazu se porovná s rokem filmu – „2024“ najde všechny filmy toho roku
        const score = Math.max(
            scoreText(entry.title, query, entry.year),
            entry.original ? scoreText(entry.original, query, entry.year) - 5 : 0,
            entry.english ? scoreText(entry.english, query, entry.year) : 0,      // anglický název přeloženého filmu (V4.2.2)
        );
        if (score > 0) results.push({ entry, score });
    }
    return results.sort((a, b) =>
        b.score - a.score
        || a.entry.year.localeCompare(b.entry.year)
        || a.entry.film.title.localeCompare(b.entry.film.title));
}

/** Najde kolekce podle názvu (nebo zkratky v adrese), slabší shoda i podle popisu. */
export function searchCollections(index, query) {
    if (!query) return [];
    const results = [];
    for (const item of index.collections) {
        const byName = Math.max(
            scoreText(item.name, query, null),
            item.english ? scoreText(item.english, query, null) : 0,
            scoreText(item.slug, query, null) - 10);
        // Popis jen při shodě začátků slov – jinak by „man“ našlo půlku popisů
        const byDescription = scoreText(item.description, query, null) >= 60 ? 20 : 0;
        const score = Math.max(byName, byDescription);
        if (score > 0) results.push({ universe: item.universe, score });
    }
    return results.sort((a, b) => b.score - a.score || a.universe.sort_order - b.universe.sort_order);
}

/**
 * Najde série uvnitř kolekcí („Cars“ → Pixar › Cars): [{ universe, franchise, count, score }].
 * Série se stejným názvem jako celá kolekce se vynechá – tu už najde searchCollections.
 */
export function searchGroups(index, query) {
    if (!query) return [];
    const results = [];
    for (const group of index.groups ?? []) {
        if (group.name.normalized === normalize(group.universe.name)) continue;
        const score = scoreText(group.name, query, null);
        if (score > 0) results.push({ ...group, score });
    }
    return results.sort((a, b) => b.score - a.score || a.universe.sort_order - b.universe.sort_order);
}

/**
 * Filtr podle zhlédnutí: "all" | "unwatched" | "watched".
 * counts = Map tmdb_id → { count } (fetchMyFilmCounts).
 */
export function filterByWatched(results, filter, counts) {
    if (filter !== "all") results = results.filter((r) => !r.entry.upcoming);   // chystaný film nejde vidět
    if (filter === "watched") return results.filter((r) => counts.has(r.entry.film.tmdb_id));
    if (filter === "unwatched") return results.filter((r) => !counts.has(r.entry.film.tmdb_id));
    return results;
}

// ---------------------------------------------------------------------
// Překlepy – „Možná jsi myslel…“ (V4.7)
// ---------------------------------------------------------------------

/** Kolik překlepů se slovu odpustí. Krátká slova a čísla (roky, díly) musí sedět přesně. */
function allowedTypos(word) {
    if (word.length < 4 || /^\d+$/.test(word)) return 0;
    return word.length < 8 ? 1 : 2;
}

/**
 * Počet překlepů mezi slovy (chybějící, přebytečné, jiné nebo prohozené písmeno).
 * Víc než max → Infinity (výpočet skončí dřív).
 */
function typoDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return Infinity;
    let older = [];
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, older[j - 2] + 1);
            current[j] = value;
            if (value < best) best = value;
        }
        if (best > max) return Infinity;
        older = previous;
        previous = current;
    }
    return previous[b.length] <= max ? previous[b.length] : Infinity;
}

/** Vzdálenost hledaného slova od slova v názvu; rozepsané slovo se porovná i se začátkem delšího. */
function wordDistance(token, word) {
    if (word.startsWith(token)) return 0;
    const max = allowedTypos(token);
    if (max === 0) return Infinity;
    const whole = typoDistance(token, word, max);
    if (word.length <= token.length) return whole;
    return Math.min(whole, typoDistance(token, word.slice(0, token.length), max) + 0.5);
}

/** Texty, podle kterých se film nebo kolekce hledá. */
const textsOf = (item) => [item.title ?? item.name, item.original, item.english].filter(Boolean);

/**
 * Slova všech názvů s jejich vzdáleností od hledaného slova. Pamatuje se u indexu – při psaní
 * dalšího slova se ta předchozí nepočítají znovu.
 */
function nearWords(index, token) {
    index.words ??= new Set([...index.films, ...index.collections].flatMap(textsOf).flatMap((text) => text.words));
    index.near ??= new Map();
    let near = index.near.get(token);
    if (!near) {
        near = new Map();
        for (const word of index.words) {
            const distance = wordDistance(token, word);
            if (distance < Infinity) near.set(word, distance);
        }
        if (index.near.size > 50) index.near.clear();
        index.near.set(token, near);
    }
    return near;
}

/** Podobnost názvu s dotazem: součet překlepů, Infinity = některé slovo nesedí. */
function similarity(text, query, near, year) {
    let sum = 0;
    for (const token of query.tokens) {
        if (year && token === year) continue;
        const words = near.get(token);
        sum += Math.min(...text.words.map((word) => words.get(word) ?? Infinity));
        if (sum === Infinity) break;
    }
    // „harrypoter“ – celý název dohromady
    if (query.compact.length >= 5) {
        sum = Math.min(sum, typoDistance(query.compact, text.compact, allowedTypos(query.compact)));
    }
    // Při stejném počtu překlepů má přednost název s podobným počtem slov (Shrek před Shrek 2)
    return sum + Math.abs(text.words.length - query.tokens.length) * 0.01;
}

/**
 * Filmy a kolekce s podobným názvem: { films: [entry], collections: [universe] }, nejpodobnější první.
 * Nechá jen ty, které se od nejlepší shody liší nejvýš o jeden překlep.
 */
export function similarNames(index, query) {
    if (!query) return { films: [], collections: [] };
    const near = new Map(query.tokens.map((token) => [token, nearWords(index, token)]));
    const find = (list) => list
        .map((item) => ({ item, distance: Math.min(...textsOf(item).map((text) => similarity(text, query, near, item.year))) }))
        .filter((r) => r.distance < Infinity);
    const films = find(index.films);
    const collections = find(index.collections);
    const limit = Math.min(...[...films, ...collections].map((r) => r.distance)) + 1;
    return {
        films: films.filter((r) => r.distance <= limit)
            // stejně překlepů: nejdřív názvy bez dalších slov (Kmotr), pak od nejstaršího (díly série)
            .sort((a, b) => Math.floor(a.distance) - Math.floor(b.distance)
                || Number(!Number.isInteger(a.distance)) - Number(!Number.isInteger(b.distance))
                || a.item.year.localeCompare(b.item.year))
            .slice(0, MAX_SIMILAR_FILMS)
            .map((r) => r.item),
        collections: collections.filter((r) => r.distance <= limit)
            .sort((a, b) => a.distance - b.distance || a.item.universe.sort_order - b.item.universe.sort_order)
            .slice(0, MAX_COLLECTION_RESULTS)
            .map((r) => r.item.universe),
    };
}

/** Je mezi výsledky (libovolné seznamy se skóre) pořádná shoda? Když ne, nabídnou se podobné názvy. */
export const hasStrongMatch = (...lists) => lists.some((list) => list.some((r) => r.score >= STRONG_SCORE));

// ---------------------------------------------------------------------
// Úryvek popisu (V4.7) – popisy hledá databáze (search_descriptions), tady se jen ukáže kde
// ---------------------------------------------------------------------

const SNIPPET_LENGTH = 180;

/** Začátek slova bez koncovky – stejné pravidlo jako v databázi (public.search_stem). */
function stemOf(word) {
    if (word.length >= 8) return word.slice(0, -3);
    if (word.length >= 6) return word.slice(0, -2);
    return word.length === 5 && /[aeiouyаеиоуяюіє]$/.test(word) ? word.slice(0, -1) : word;
}

/** Část popisu kolem prvního nalezeného slova: [{ text, match }]; match = zvýraznit. */
export function descriptionSnippet(overview, rawQuery) {
    const text = (overview ?? "").trim();
    if (text === "") return [];
    const stems = (parseQuery(rawQuery)?.tokens ?? []).filter((token) => token.length > 2).map(stemOf);
    const hits = [...text.matchAll(/[\p{L}\p{N}]+/gu)]
        .filter((m) => stems.some((stem) => normalize(m[0]).startsWith(stem)))
        .map((m) => ({ start: m.index, end: m.index + m[0].length }));

    // Výřez začíná kousek před první shodou a drží se celých slov
    let from = 0;
    let to = text.length;
    if (text.length > SNIPPET_LENGTH) {
        from = Math.max(0, Math.min((hits[0]?.start ?? 0) - 50, text.length - SNIPPET_LENGTH));
        if (from > 0) from = text.indexOf(" ", from) + 1;
        to = Math.min(text.length, from + SNIPPET_LENGTH);
        if (to < text.length) to = Math.max(text.lastIndexOf(" ", to), hits[0]?.end ?? 0);
    }

    const parts = [];
    let position = from;
    for (const hit of hits.filter((x) => x.start >= from && x.end <= to)) {
        if (hit.start > position) parts.push({ text: text.slice(position, hit.start), match: false });
        parts.push({ text: text.slice(hit.start, hit.end), match: true });
        position = hit.end;
    }
    if (position < to) {
        const rest = text.slice(position, to);
        parts.push({ text: to < text.length ? rest.replace(/[\s.,;:–—-]+$/, "") : rest, match: false });      // „dívky…“, ne „dívky.…“
    }
    if (from > 0) parts.unshift({ text: "…", match: false });
    if (to < text.length) parts.push({ text: "…", match: false });
    return parts;
}
