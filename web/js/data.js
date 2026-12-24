// Práce s daty: univerza, filmy, zhlédnutí.
// Čistá logika – vrací data, nic nevykresluje.

import { supabase } from "./supabase.js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";
import { cached, invalidate } from "./cache.js";
import { backdropUrl } from "./dom.js";
import { LANG } from "./texts.js";
import { check, fetchAllRows } from "./db.js";
import { catalog, universeRows, categoryRows, catalogItems, otherFilms as filmsWithoutCollection, universeDetail } from "./catalog-store.js";
import { TRANSLATED, catalogReady, localizeUniverse, localizeCategory, localizeItem, localizeRows, localizeFilm } from "./catalog-i18n.js";

/** Počká na překlady katalogu (V4.2.2) a přeloží jimi načtená data; v angličtině nic nedělá. */
async function translated(promise, apply) {
    const [data] = await Promise.all([promise, catalogReady]);
    if (TRANSLATED && data) apply(data);
    return data;
}

/** Data z katalogu v prohlížeči (V4.11), a když ještě není, z databáze. */
async function fromCatalog(parts, pick, query) {
    const stored = await parts;
    return (stored && pick(stored)) ?? query();
}

/**
 * Všechna univerza seřazená pro hlavní obrazovku, včetně obalu a postupu.
 * Nepřihlášený uživatel dostane watchedCount = 0.
 */
export async function fetchUniverses() {
    // Seznam kolekcí z mezipaměti (mění se jen v adminu); postup vždy čerstvý
    const [universes, progress] = await Promise.all([
        fetchUniverseRows(),
        // Postup jen na pár sekund – sdílí ho přednačtení při startu a první vykreslení;
        // po zhlédnutí nebo přihlášení se zahodí (invalidateProgress)
        cached("progress", () => supabase
            .from("universe_progress")
            .select("universe_id, total_count, watched_count")
            .then(check), 10_000),
    ]);

    const progressById = new Map(progress.map((p) => [p.universe_id, p]));
    return universes.map((universe) => {
        const p = progressById.get(universe.id);
        return {
            ...universe,
            categoryIds: (universe.universe_categories ?? []).map((uc) => uc.category_id),
            totalCount: p?.total_count ?? 0,
            watchedCount: p?.watched_count ?? 0,
        };
    });
}

/**
 * Řádky kolekcí bez postupu (v mezipaměti). Sdílí je přehled, hledání i achievementy
 * (V3.6.4 – dřív si achievementy stahovaly kolekce ještě jednou).
 */
export function fetchUniverseRows() {
    return cached("universes", () => translated(fromCatalog(catalog.stored(), universeRows, () => supabase
        .from("universes")
        .select("id, slug, name, description, color, kind, sort_order, cover_tmdb_id, cover:films(title, poster_path, backdrop_path), universe_categories(category_id)")
        .order("sort_order")
        .order("id")
        .then(check)), (rows) => rows.forEach(localizeUniverse)));
}

/**
 * Všechny položky kolekcí s filmy (v mezipaměti). Sdílí je hledání, „Co dneska?“
 * i achievementy (V3.6.4 – dřív dva samostatné velké dotazy na stejnou tabulku).
 * Stránky po 1 000 řádcích se stahují po třech najednou (katalog má přes 1 000 položek).
 */
export function fetchCatalogItems() {
    return cached("search-items", () => translated(fromCatalog(catalog.full(), catalogItems, () => fetchAllRows(() => supabase
        .from("universe_items")
        .select("id, universe_id, release_order, is_optional, franchise, is_upcoming, film:films(tmdb_id, title, original_title, release_date, runtime, poster_path)")
        .order("id"), { parallel: 3 })), (rows) => rows.forEach((item) => localizeItem(item))));
}

/**
 * Všechny kategorie (sekce přehledu) v pořadí.
 * original = bez překladu (admin panel – V4.2.2; jinak by se přeložený název mohl uložit).
 */
export function fetchCategories({ original = false } = {}) {
    const load = () => supabase
        .from("categories")
        .select("id, slug, name, color, sort_order")
        .order("sort_order")
        .then(check);
    if (original) return cached("categories-original", load);
    return cached("categories", () => translated(fromCatalog(catalog.stored(), categoryRows, load), (rows) => rows.forEach(localizeCategory)));
}

/**
 * Podklady pro vyhledávání a „Co dneska?“: kolekce (s postupem) a všechny filmy s tím,
 * do kterých kolekcí patří. Seznam filmů se mění zřídka – drží se v mezipaměti.
 */
export async function fetchSearchData() {
    const [universes, items, otherFilms] = await Promise.all([
        fetchUniverses(),
        fetchCatalogItems(),
        // Filmy mimo kolekce – schválené požadavky (V3.5.1); chyba (stará databáze) nevadí
        cached("other-films", () => translated(fromCatalog(catalog.full(), filmsWithoutCollection, () => fetchAllRows(() => supabase
            .from("other_films")
            .select("tmdb_id, title, original_title, release_date, runtime, poster_path")
            .order("tmdb_id"))), (rows) => rows.forEach((film) => localizeFilm(film)))).catch(() => []),
    ]);
    return { universes, items, otherFilms };
}

/**
 * Filmy podle slov v popisu (V4.7) – hledá databáze v jazyce aplikace: [{ tmdb_id, overview }],
 * nejlepší shoda první. Chyba (databáze bez migrace V4.7, výpadek) = prázdný seznam.
 */
export function searchDescriptions(text) {
    if (text.trim().length < 3) return Promise.resolve([]);
    return supabase.rpc("search_descriptions", { p_lang: LANG, p_query: text.trim() })
        .then(({ data }) => data ?? [], () => []);
}

/** Pořadí typů kolekcí na přehledu – cesty až na konci (V3.0.1; dřív byly první), režiséři za studii (V4.3.5), za nimi herci (V4.6). */
export const KIND_ORDER = ["series", "studio", "director", "actor", "genre", "path"];

/**
 * Jedno univerzum podle adresy (slug) včetně filmů v pořadí vydání, nebo null.
 * Jeden dotaz (filmy vnořené v kolekci) místo dvou po sobě; výsledek je v mezipaměti.
 *
 * Vrací { ...kolekce, items, upcoming }: items = vydané filmy (s nimi pracuje celá
 * stránka – postup, Up next, pohledy), upcoming = chystané filmy pro oddíl
 * Coming soon (V3.3), seřazené podle data premiéry. Film v den premiéry už patří
 * do items (V3.3.1); chystané za hranicí let (viz inComingSoonWindow) se neukazují.
 * original = bez překladu (admin panel – V4.2.2; editor by jinak uložil přeložené texty).
 */
export function fetchUniverse(slug, { original = false } = {}) {
    const key = original ? `universe-original:${slug}` : `universe:${slug}`;
    return cached(key, async () => {
        // Admin panel (original) bere kolekci vždy z databáze
        const stored = original ? null : catalog.stored();
        const universe = await translated(fromCatalog(stored, (parts) => universeDetail(parts, slug), () => supabase
            .from("universes")
            .select(`
                id, slug, name, description, color, kind, cover_tmdb_id,
                cover:films(title, poster_path, backdrop_path),
                categories(id, slug, name, color, sort_order),
                universe_items(
                    id, release_order, story_order, group_label, franchise, label, is_optional, is_upcoming, note,
                    film:films(tmdb_id, title, original_title, release_date, runtime, poster_path, backdrop_path)
                )
            `)
            .eq("slug", slug)
            .order("release_order", { referencedTable: "universe_items" })
            .maybeSingle()
            .then(check)), (row) => {
            if (original) return;
            localizeUniverse(row);
            row.categories?.forEach(localizeCategory);
            row.universe_items?.forEach((item) => localizeItem(item));
        });
        if (!universe) return null;
        const { universe_items: all, ...rest } = universe;
        const items = (all ?? []).filter((item) => !isUpcoming(item));
        const upcoming = (all ?? [])
            .filter((item) => isUpcoming(item) && inComingSoonWindow(item.film))
            .sort(byPremiere);
        // Oznámené na později (za hranicí let) – web je neukazuje, vidí je jen admin
        const later = (all ?? []).filter((item) => isUpcoming(item) && !inComingSoonWindow(item.film));
        return { ...rest, items, upcoming, later };
    });
}

/** Řazení chystaných filmů: podle data premiéry, film bez data až na konec (pak podle seedu). */
export function byPremiere(a, b) {
    const da = a.film?.release_date ?? "9999";
    const db = b.film?.release_date ?? "9999";
    return da.localeCompare(db) || (a.release_order ?? 0) - (b.release_order ?? 0);
}

// ---------------------------------------------------------------------
// Coming soon (V3.3 / V3.3.1)
// ---------------------------------------------------------------------

/** Kolik let dopředu Coming soon ukazuje – celé roky, posouvá se samo s dnešním datem. */
export const COMING_SOON_YEARS = 5;

/**
 * Je položka kolekce chystaný film? Rozhoduje datum premiéry (V3.3.2): dokud nebyla, je chystaný –
 * i když TMDB už hlásí „Released“. Bez data rozhodne příznak is_upcoming z importu.
 * V den premiéry se film přepne sám (stejné pravidlo má pohled universe_progress).
 */
export function isUpcoming(item) {
    const date = item?.film?.release_date;
    return date ? date > todayLocal() : Boolean(item?.is_upcoming);
}

/** Poslední rok, který Coming soon ukazuje: letos + 5 (v roce 2026 → celý rok 2031). */
export function comingSoonLastYear() {
    return new Date().getFullYear() + COMING_SOON_YEARS;
}

/** Patří chystaný film do Coming soon? Rozhoduje jen rok premiéry; film bez data ano („Date TBA“). */
export function inComingSoonWindow(film) {
    if (!film?.release_date) return true;
    return Number(film.release_date.slice(0, 4)) <= comingSoonLastYear();
}

/**
 * Všechny chystané filmy ze všech kolekcí pro stránku Coming soon (V3.3.1):
 * [{ film, universes }] seřazené podle premiéry (bez data na konci).
 * Film ve více kolekcích je jednou a nese seznam kolekcí (série první).
 * Bere se ze stejného seznamu filmů jako hledání (V3.3.2) – chystaný se pozná podle data,
 * ne jen podle příznaku, takže dotaz na is_upcoming nestačí.
 * Filmy bez kolekce (V4.6) mají seznam kolekcí prázdný.
 */
export async function fetchComingSoon() {
    const { universes, items, otherFilms } = await fetchSearchData();
    return comingSoonEntries(universes, items, otherFilms);
}

/** Výpočet pro fetchComingSoon – z načtených kolekcí, jejich filmů a filmů bez kolekce. */
export function comingSoonEntries(universes, items, otherFilms = []) {
    const universeById = new Map(universes.map((u) => [u.id, u]));

    const byFilm = new Map();
    for (const item of items) {
        const universe = universeById.get(item.universe_id);
        if (!item.film || !universe || !isUpcoming(item) || !inComingSoonWindow(item.film)) continue;
        const entry = byFilm.get(item.film.tmdb_id) ?? { film: item.film, universes: [] };
        if (!entry.universes.includes(universe)) entry.universes.push(universe);
        byFilm.set(item.film.tmdb_id, entry);
    }
    for (const film of otherFilms) {
        // bez kolekce není příznak is_upcoming – film bez data premiéry se bere jako chystaný
        if (isUpcoming({ film, is_upcoming: true }) && inComingSoonWindow(film)) byFilm.set(film.tmdb_id, { film, universes: [] });
    }

    // Kolekce u filmu: série první, pak studia a výběry; filmy podle premiéry, bez data na konci
    const kindRank = (u) => Math.max(0, KIND_ORDER.indexOf(u.kind ?? "series"));
    for (const entry of byFilm.values()) {
        entry.universes.sort((a, b) => kindRank(a) - kindRank(b) || a.sort_order - b.sort_order);
    }
    return [...byFilm.values()].sort((a, b) =>
        (a.film.release_date ?? "9999").localeCompare(b.film.release_date ?? "9999")
        || a.film.title.localeCompare(b.film.title));
}

/**
 * Rozdělí chystané filmy po čtvrtletích: [{ key, year, quarter, items }] v pořadí;
 * filmy bez data na konci ve skupině s quarter = null.
 */
export function groupByQuarter(entries) {
    const groups = [];
    for (const entry of entries) {
        const date = entry.film.release_date;
        const year = date ? Number(date.slice(0, 4)) : null;
        const quarter = date ? Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1 : null;
        const key = date ? `${year}-Q${quarter}` : "tba";
        let group = groups[groups.length - 1];
        if (!group || group.key !== key) {
            group = { key, year, quarter, items: [] };
            groups.push(group);
        }
        group.items.push(entry);
    }
    return groups;
}

/**
 * Přednačtení kolekce, než na ni uživatel klikne (najetí myší / dotyk na kartu):
 * data do mezipaměti a banner do mezipaměti prohlížeče. Chyby se ignorují.
 */
const prefetched = new Set();
export function prefetchUniverse(slug, backdropPath = null) {
    if (prefetched.has(slug)) return;
    prefetched.add(slug);
    fetchUniverse(slug).catch(() => prefetched.delete(slug));
    const image = backdropUrl(backdropPath);
    if (image) new Image().src = image;
}

/**
 * Počty zhlédnutí přihlášeného uživatele: Map tmdb_id → { count, lastWatchedOn }.
 * Nepřihlášený uživatel dostane prázdnou mapu.
 */
export async function fetchMyFilmCounts(signedIn) {
    if (!signedIn) return new Map();
    return takeWarm("counts") ?? loadMyFilmCounts();
}

async function loadMyFilmCounts() {
    const rows = await supabase
        .from("my_film_counts")
        .select("tmdb_id, watch_count, last_watched_on")
        .then(check);
    return new Map(rows.map((r) => [r.tmdb_id, {
        count: r.watch_count,
        lastWatchedOn: r.last_watched_on,
    }]));
}

/**
 * Dnešní datum podle hodin uživatele ("2026-11-05").
 * Databáze běží v UTC – po půlnoci by jinak zapsala včerejšek.
 */
export function todayLocal() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Zahodí uložený postup (po zhlédnutí, přihlášení, odhlášení). */
export function invalidateProgress() {
    invalidate("progress");
    warm.clear();
}

// Přednačtení při startu (V3.6.4): osobní data (zhlédnutí, watchlist) se začnou stahovat
// hned, souběžně s ověřením přihlášení – přehled je pak použije jen jednou a jen čerstvé
// (do 10 s). Jinak se vždy načítají znovu, protože se mění.
const warm = new Map();             // klíč → { at, promise }
const WARM_MS = 10_000;

function takeWarm(key) {
    const hit = warm.get(key);
    warm.delete(key);
    return hit && Date.now() - hit.at < WARM_MS ? hit.promise : null;
}

function putWarm(key, promise) {
    promise.catch(() => warm.delete(key));
    warm.set(key, { at: Date.now(), promise });
}

/** Oznámí zbytku aplikace, že se změnila zhlédnutí (např. kvůli achievementům). */
function watchesChanged() {
    invalidateProgress();
    warm.clear();
    document.dispatchEvent(new CustomEvent("watches-changed"));
}

/**
 * Přednačtení dat přehledu hned při startu – souběžně s přihlášením a načtením profilu
 * (dřív se na ně čekalo). Chyby se ignorují, zopakuje je samotná obrazovka.
 */
export function warmOverview() {
    fetchUniverses().catch(() => {});
    fetchCategories().catch(() => {});
    // Přihlášený (relace uložená v prohlížeči – zjistí se bez sítě): rovnou i podklady pro
    // „Co dneska?“ – dřív se na ně čekalo, až se načte profil a vykreslí přehled
    supabase.auth.getSession().then(({ data }) => {
        if (!data.session) return;
        fetchSearchData().catch(() => {});
        putWarm("counts", loadMyFilmCounts());
        putWarm("watchlist", loadWatchlistIds());
    }).catch(() => {});
}

/** Stáhne katalog do prohlížeče, aby byla další návštěva rychlá (V4.11). Ne, když uživatel šetří data. */
export function saveCatalog() {
    if (!navigator.connection?.saveData) catalog.full().catch(() => {});
}

/** +1: zapíše nové zhlédnutí (výchozí datum je dnešek podle hodin uživatele). */
export async function addWatch(tmdbId, watchedOn = todayLocal()) {
    await supabase.from("watches").insert({ tmdb_id: tmdbId, watched_on: watchedOn }).then(check);
    watchesChanged();
}

/**
 * „Seen before“ (V3.6.1): film(y) jsem viděl dřív, datum nevím. Počítá se do filmů a kolekcí,
 * ne do časových statistik. Jde i hromadně (celá kolekce najednou).
 */
export async function addSeenBefore(tmdbIds) {
    const ids = [...new Set(tmdbIds)];
    if (ids.length === 0) return;
    const today = todayLocal();
    for (let i = 0; i < ids.length; i += 500) {
        await supabase.from("watches")
            .insert(ids.slice(i, i + 500).map((tmdb_id) => ({ tmdb_id, watched_on: today, seen_before: true })))
            .then(check);
    }
    watchesChanged();
}

/** −1: smaže nejnovější zhlédnutí. Vrací nový počet. */
export async function removeLatestWatch(tmdbId) {
    const count = await supabase.rpc("remove_latest_watch", { p_tmdb_id: tmdbId }).then(check);
    watchesChanged();
    return count;
}

// ---------------------------------------------------------------------
// Stránka filmu (V4.5)
// ---------------------------------------------------------------------

/** Film podle čísla TMDB (název v jazyce aplikace), nebo null, když v katalogu není. */
export function fetchFilm(tmdbId) {
    return translated(supabase.from("films").select("*").eq("tmdb_id", tmdbId).maybeSingle().then(check),
        (film) => localizeFilm(film));
}

/** Žánry, země, herci a štáb; null = ještě nestažené (nebo databáze před migrací V4.5). */
export function fetchFilmDetails(tmdbId) {
    return supabase.from("film_details").select("*").eq("tmdb_id", tmdbId).maybeSingle()
        .then(({ data }) => data ?? null, () => null);
}

/** Přeložený popis filmu { overview }, nebo null (angličtina, chybějící překlad). */
export function fetchFilmTranslation(tmdbId) {
    if (!TRANSLATED) return Promise.resolve(null);
    return supabase.from("film_translations").select("overview").eq("tmdb_id", tmdbId).eq("lang", LANG).maybeSingle()
        .then(({ data }) => data ?? null, () => null);
}

/** Položky kolekcí s tímhle filmem: [{ universe_id, is_upcoming }]. */
export function fetchFilmMemberships(tmdbId) {
    return supabase.from("universe_items").select("universe_id, is_upcoming").eq("tmdb_id", tmdbId).then(check);
}

/** Veřejná akce Edge Function tmdb nad jedním filmem. Chyba → null. */
async function filmAction(action, tmdbId) {
    try {
        const response = await fetch(`${SUPABASE_URL}/functions/v1/tmdb?action=${action}&id=${tmdbId}`, {
            headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
        });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

/** Dohledá trailer na TMDB a uloží ho; vrací klíč videa, nebo null. */
export const lookupTrailer = async (tmdbId) => (await filmAction("film-trailer", tmdbId))?.key ?? null;

/** Stáhne z TMDB herce, štáb, žánry a země a uloží je; vrací řádek film_details, nebo null. */
export const lookupFilmDetails = async (tmdbId) => (await filmAction("film-details", tmdbId))?.details ?? null;

/** Moje zhlédnutí jednoho filmu: [{ id, watched_on, seen_before }]. */
export function fetchFilmWatches(tmdbId) {
    return supabase.from("watches").select("id, watched_on, seen_before").eq("tmdb_id", tmdbId).then(check);
}

/** Opraví datum zhlédnutí; „Seen before“ tím dostane datum a počítá se i do časových statistik. */
export async function updateWatchDate(watchId, watchedOn) {
    await supabase.from("watches").update({ watched_on: watchedOn, seen_before: false }).eq("id", watchId).then(check);
    watchesChanged();
}

/** Smaže jedno konkrétní zhlédnutí. */
export async function deleteWatch(watchId) {
    await supabase.from("watches").delete().eq("id", watchId).then(check);
    watchesChanged();
}

// ---------------------------------------------------------------------
// Watchlist („chci vidět“)
// ---------------------------------------------------------------------

/** ID filmů ve watchlistu přihlášeného uživatele (prázdné pro nepřihlášeného). */
export async function fetchWatchlistIds(signedIn) {
    if (!signedIn) return new Set();
    return takeWarm("watchlist") ?? loadWatchlistIds();
}

async function loadWatchlistIds() {
    const rows = await supabase.from("watchlist").select("tmdb_id").then(check);
    return new Set(rows.map((r) => r.tmdb_id));
}

/**
 * Watchlist s údaji o filmech a univerzy, ve kterých film je.
 * Seřazený od naposledy přidaného.
 */
export async function fetchWatchlist() {
    const rows = await translated(supabase
        .from("watchlist")
        .select("tmdb_id, added_at, film:films(tmdb_id, title, release_date, runtime, poster_path)")
        .order("added_at", { ascending: false })
        .then(check), localizeRows);
    if (rows.length === 0) return [];

    const memberships = await supabase
        .from("universe_items")
        .select("tmdb_id, is_upcoming, universe:universes(slug, name, color, sort_order)")
        .in("tmdb_id", rows.map((r) => r.tmdb_id))
        .then(check);

    const universesByFilm = new Map();
    const upcomingIds = new Set();      // filmy, které ještě nevyšly (Coming soon, V3.3)
    for (const m of memberships) {
        localizeUniverse(m.universe);
        if (m.is_upcoming) upcomingIds.add(m.tmdb_id);
        if (!m.universe) continue;
        const list = universesByFilm.get(m.tmdb_id) ?? [];
        list.push(m.universe);
        universesByFilm.set(m.tmdb_id, list);
    }
    return rows.map((r) => ({
        ...r,
        upcoming: isUpcoming({ is_upcoming: upcomingIds.has(r.tmdb_id), film: r.film }),
        universes: (universesByFilm.get(r.tmdb_id) ?? []).sort((a, b) => a.sort_order - b.sort_order),
    }));
}

export async function addToWatchlist(tmdbId) {
    await supabase.from("watchlist").insert({ tmdb_id: tmdbId }).then(check);
}

export async function removeFromWatchlist(tmdbId) {
    await supabase.from("watchlist").delete().eq("tmdb_id", tmdbId).then(check);
}

/** První neviděný povinný film v pořadí vydání, nebo null (univerzum je hotové). */
export function nextUnwatched(items, counts) {
    return items.find((item) => !item.is_optional && !counts.has(item.film.tmdb_id)) ?? null;
}

/** Postup v univerzu podle aktuálních počtů (volitelné filmy se nepočítají; chystané už v items nejsou). */
export function computeProgress(items, counts) {
    const required = items.filter((item) => !item.is_optional);
    const watched = required.filter((item) => (counts.get(item.film.tmdb_id)?.count ?? 0) > 0);
    return { total: required.length, watched: watched.length };
}

/** Procento z postupu (0–100). */
export function percent({ total, watched }) {
    return total === 0 ? 0 : Math.round((watched / total) * 100);
}
