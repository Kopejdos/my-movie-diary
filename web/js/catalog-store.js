// Katalog uložený v prohlížeči (V4.11) – kolekce, jejich filmy, kategorie a názvy v jazyce aplikace.
//
// Při další návštěvě se katalog vezme z úložiště (catalog-db.js) a na pozadí se databáze zeptá jen na
// změny: funkce catalog_sync dostane otisky uložených dílů a vrátí jen ty, které se liší. Změny se
// ukážou při dalším přechodu na jinou obrazovku.
//
//   stored() – uložený katalog, nebo null (první návštěva) – nikdy nečeká na síť
//   full()   – uložený katalog, a když není, stáhne ho; null = nejde to (databáze bez migrace, výpadek)
//
// Po úpravě v admin panelu (clearDataCache) se uložený katalog nepoužije, dokud se nestáhnou změny.
// null vždy znamená „použij původní dotazy“ (data.js), takže web funguje i bez migrace V4.11.
// Osobní data (zhlédnutí, hodnocení, watchlist) se tu neukládají.

import { supabase } from "./supabase.js";
import { LANG } from "./texts.js";
import { dropDataCache, onDataCacheCleared } from "./cache.js";
import { readParts, writeParts } from "./catalog-db.js";

const SYNC_EVERY_MS = 5 * 60 * 1000;
const ITEM_PARTS = 32;          // počty dílů musí sedět s funkcí catalog_sync
const FILM_PARTS = 64;

// ---------------------------------------------------------------------
// Uložení a aktualizace
// ---------------------------------------------------------------------

/** Nová mapa dílů se zapracovanými změnami. */
export function mergeParts(parts, { changed, gone }) {
    const merged = new Map(parts ?? []);
    for (const key of gone) merged.delete(key);
    for (const [key, part] of Object.entries(changed)) merged.set(key, part);
    return merged;
}

/** Správce katalogu; úložiště, server a hodiny dostane zvenku (kvůli testům). */
export function createCatalog({ read, write, sync, onUpdate, now = Date.now }) {
    let parts = null;
    let reading = null;
    let syncing = null;
    let syncedAt = -Infinity;
    let edits = 0;              // kolikrát se katalog upravil v admin panelu
    let syncedEdits = 0;        // které úpravy už stažený katalog obsahuje
    const fresh = () => parts && edits === syncedEdits;

    const load = () => reading ??= Promise.resolve().then(read).then((saved) => {
        if (!parts && saved?.has("collections")) parts = saved;      // bez kolekcí = nedopsané nebo poškozené
    }).catch(() => {});

    async function update() {
        const startEdits = edits;
        const answer = await sync(Object.fromEntries([...(parts ?? [])].map(([key, part]) => [key, part.hash])));
        const first = !parts;
        const changes = Object.keys(answer.changed).length + answer.gone.length > 0;
        if (changes) {
            parts = mergeParts(parts, answer);
            Promise.resolve(write(answer)).catch(() => {});          // plný disk nevadí, jen se příště stáhne znovu
        }
        syncedAt = now();
        syncedEdits = startEdits;
        if (changes && !first) onUpdate();
    }
    const refresh = () => syncing ??= update().finally(() => { syncing = null; });

    function current() {
        if (now() - syncedAt > SYNC_EVERY_MS) refresh().catch(() => {});
        return parts;
    }

    return {
        async stored() {
            await load();
            return fresh() ? current() : null;
        },
        async full() {
            await load();
            if (fresh()) return current();
            try {
                await refresh();
                if (!fresh()) await refresh();                       // úprava přišla během stahování
            } catch {
                return null;
            }
            return fresh() ? parts : null;
        },
        markEdited() { edits++; },
        setSync(next) { sync = next; },
    };
}

const updateListeners = new Set();
/** Odběr změny katalogu stažené na pozadí. */
export const onCatalogUpdate = (listener) => { updateListeners.add(listener); };

export const catalog = createCatalog({
    read: () => readParts(LANG),
    write: (answer) => writeParts(LANG, answer),
    sync: async (have) => {
        const { data, error } = await supabase.rpc("catalog_sync", { p_lang: LANG, p_have: have });
        if (error) throw new Error(error.message);
        return data;
    },
    onUpdate: () => {
        dropDataCache();
        for (const listener of updateListeners) listener();
    },
});
onDataCacheCleared(() => catalog.markEdited());

// ---------------------------------------------------------------------
// Řádky ve stejném tvaru, jaký vracejí dotazy v data.js
// Vracejí se nové objekty – překlady (catalog-i18n.js) je upravují na místě. Filmy se sdílejí:
// jejich překlad je pokaždé stejný a skládat je pro každou kolekci znovu by zdržovalo.
// ---------------------------------------------------------------------

const filmMaps = new WeakMap();         // data dílu → Map(tmdb_id → film); změněný díl má nová data

function filmMap(data) {
    let map = filmMaps.get(data);
    if (!map) {
        map = new Map(data.map(([tmdb_id, title, original_title, release_date, runtime, poster_path, backdrop_path]) =>
            [tmdb_id, { tmdb_id, title, original_title, release_date, runtime, poster_path, backdrop_path }]));
        filmMaps.set(data, map);
    }
    return map;
}

function findFilm(parts, tmdbId) {
    const part = tmdbId ? parts.get(`f${tmdbId % FILM_PARTS}`) : null;
    return (part && filmMap(part.data).get(tmdbId)) ?? null;
}

function* rowsOf(parts, prefix, count) {
    for (let i = 0; i < count; i++) yield* parts.get(`${prefix}${i}`)?.data ?? [];
}

function toItem(parts, row) {
    const [id, universe_id, tmdbId, release_order, story_order, group_label, franchise, label, is_optional, is_upcoming, note] = row;
    return {
        id, universe_id, release_order, story_order, group_label, franchise, label, is_optional, is_upcoming, note,
        film: findFilm(parts, tmdbId),
    };
}

const collectionsOf = (parts) => parts.get("collections").data;
const withCover = (parts, { category_ids, ...universe }) => ({ ...universe, cover: findFilm(parts, universe.cover_tmdb_id) });

/** Kolekce pro přehled (fetchUniverseRows). */
export function universeRows(parts) {
    return collectionsOf(parts).map((universe) => ({
        ...withCover(parts, universe),
        universe_categories: universe.category_ids.map((category_id) => ({ category_id })),
    }));
}

/** Kategorie v pořadí (fetchCategories). */
export const categoryRows = (parts) => (parts.get("categories")?.data ?? []).map((category) => ({ ...category }));

/** Všechny položky kolekcí s filmy (fetchCatalogItems). */
export function catalogItems(parts) {
    return [...rowsOf(parts, "i", ITEM_PARTS)].map((row) => toItem(parts, row))
        .filter((item) => item.film).sort((a, b) => a.id - b.id);
}

/** Filmy, které nejsou v žádné kolekci (pohled other_films). */
export function otherFilms(parts) {
    const filed = new Set();
    for (const row of rowsOf(parts, "i", ITEM_PARTS)) filed.add(row[2]);
    const films = [];
    for (const [tmdbId] of rowsOf(parts, "f", FILM_PARTS)) if (!filed.has(tmdbId)) films.push(findFilm(parts, tmdbId));
    return films.sort((a, b) => a.tmdb_id - b.tmdb_id);
}

/** Jedna kolekce s položkami a kategoriemi (fetchUniverse), nebo null. */
export function universeDetail(parts, slug) {
    const universe = collectionsOf(parts).find((u) => u.slug === slug);
    if (!universe) return null;
    const rows = parts.get(`i${universe.id % ITEM_PARTS}`)?.data ?? [];
    return {
        ...withCover(parts, universe),
        categories: categoryRows(parts).filter((category) => universe.category_ids.includes(category.id)),
        universe_items: rows.filter((row) => row[1] === universe.id).map((row) => toItem(parts, row))
            .filter((item) => item.film).sort((a, b) => a.release_order - b.release_order),
    };
}

/** Názvy filmů v jazyce aplikace: Map(tmdb_id → název). */
export function filmTitles(parts) {
    const titles = new Map();
    for (const row of rowsOf(parts, "f", FILM_PARTS)) if (row[7]) titles.set(row[0], row[7]);
    return titles;
}

/** Opravené názvy a popisy kolekcí z databáze: { slug: { name?, description? } }. */
export const collectionTexts = (parts) => parts.get("texts")?.data ?? {};
