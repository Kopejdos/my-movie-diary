// Achievementy – výpočet ze zhlédnutí, která už jsou v databázi.
// Čistá logika (bez vykreslování). Nic se neukládá do databáze: odznaky
// i data odemčení se spočítají ze zhlédnutí, takže fungují i zpětně.
//
// Úrovně jdou škálovat – stačí připsat další číslo do `tiers`.
//
// V3.6.1 – přepracování postupu: strmější křivka úrovní, XP za kolekci podle její velikosti,
// vyšší úrovně achievementů. Zhlédnutí „Seen before“ (bez data) se počítají do filmů,
// opakování a kolekcí, ale ne do času (Screen Time) ani do Marathonu.

import { supabase } from "./supabase.js";
import { cached } from "./cache.js";
import { TEXTS } from "./texts.js";
import { isUpcoming, fetchUniverseRows, fetchCatalogItems, fetchCategories } from "./data.js";
import { fetchAllRows } from "./db.js";
import { catalogReady, localizeRows } from "./catalog-i18n.js";

// ---------------------------------------------------------------------
// Definice
// ---------------------------------------------------------------------

/** Názvy úrovní podle pořadí (víc úrovní = další názvy, pak čísla). */
export const TIER_LABELS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Legend"];

/** Achievementy s úrovněmi. `measure` určuje, z čeho se počítá postup. */
export const ACHIEVEMENTS = [
    { key: "first", icon: "🎬", measure: "distinctFilms", tiers: [1] },
    { key: "collector", icon: "🎞️", measure: "distinctFilms", tiers: [10, 50, 100, 200, 500, 1000] },
    { key: "screen-time", icon: "⏱️", measure: "hours", tiers: [24, 100, 200, 500, 1000] },
    { key: "marathon", icon: "🏃", measure: "bestDay", tiers: [3, 5, 8] },
    { key: "rewatcher", icon: "🔁", measure: "mostRewatched", tiers: [3, 5, 10] },
    { key: "completionist", icon: "🏆", measure: "completedCollections", tiers: [1, 5, 10, 20, 50] },
];

/** Fanoušek kategorie – úrovně podle počtu dokončených kolekcí v kategorii. */
export const CATEGORY_FAN_TIERS = [1, 3, 5];

/** Pathfinder – úrovně podle počtu dokončených cest (V1.8). */
export const PATHFINDER_TIERS = [1, 3, 5];

/** Auteur – úrovně podle počtu dokončených kolekcí režisérů (V4.3.5). */
export const AUTEUR_TIERS = [1, 3, 5];

/** Starstruck – úrovně podle počtu dokončených kolekcí herců (V4.6); stejně v databázi (compute_user_xp). */
export const STARSTRUCK_TIERS = [1, 3, 5];

/** Ikony kategorií (neznámá kategorie dostane hvězdu). */
export const CATEGORY_ICONS = {
    superhero: "🦸",
    "scifi-fantasy": "🚀",      // do V3.1.2
    scifi: "🚀",
    fantasy: "🐉",
    animation: "🎨",
    "action-adventure": "💥",
    horror: "🔪",
    comedy: "😂",
    "crime-thriller": "🕵️",
    family: "🧸",
    war: "🎖️",
    drama: "🎭",
    western: "🤠",              // V4.3.2
    anime: "🎌",                // V4.3.7
    "czech-slovak": "🇨🇿",       // V4.3.7
    romance: "💕",              // V4.12.1
};

export function tierLabel(index, count) {
    if (count <= 1) return null;
    return TIER_LABELS[index] ?? `Tier ${index + 1}`;
}

/**
 * Úrovně omezené počtem dostupných kolekcí: úrovně nad počet nemají smysl a menší
 * skupina má jako nejvyšší úroveň „dokonči všechny“ (např. 2 kolekce → úrovně 1 a 2).
 */
function scaledTiers(tiers, available) {
    const result = tiers.filter((t) => t <= available);
    if (available < tiers.at(-1) && !result.includes(available)) result.push(available);
    return result;
}

// ---------------------------------------------------------------------
// Načtení dat
// ---------------------------------------------------------------------

/** Vše, co je k výpočtu potřeba: vlastní zhlédnutí + katalog (kolekce, filmy, kategorie). */
export async function fetchAchievementData() {
    const [watches, catalog] = await Promise.all([
        fetchAllRows(() => supabase
            .from("watches")
            .select("tmdb_id, watched_on, seen_before, created_at, film:films(title, poster_path, release_date, runtime)")
            .order("watched_on")
            .order("created_at")
            .order("id")),          // id: jednoznačné pořadí pro stránkování
        fetchCatalogData(),
        catalogReady,
    ]);
    return { watches: localizeRows(watches), ...catalog };
}

/**
 * Katalog: kolekce, jejich filmy a kategorie (stejný pro všechny uživatele, i veřejné profily).
 * V mezipaměti – po každém +1 se tak znovu stahují jen zhlédnutí, ne celý katalog.
 */
export function fetchCatalogData() {
    return cached("catalog", loadCatalogData);
}

async function loadCatalogData() {
    // Stejná data jako přehled a hledání (V3.6.4) – po otevření přehledu se nic znovu nestahuje
    const [universeRows, catalogItems, categories] = await Promise.all([
        fetchUniverseRows(), fetchCatalogItems(), fetchCategories(),
    ]);
    return {
        universes: universeRows.map(({ id, slug, name, color, kind }) => ({ id, slug, name, color, kind })),
        // Chystané filmy (Coming soon, V3.3) se do postupu ani achievementů nepočítají –
        // v den premiéry už ano (V3.3.1)
        items: catalogItems
            .filter((item) => !isUpcoming(item))
            .map(({ universe_id, film, is_optional }) => ({ universe_id, tmdb_id: film.tmdb_id, is_optional })),
        categories,
        links: universeRows.flatMap((u) => (u.universe_categories ?? [])
            .map((uc) => ({ universe_id: u.id, category_id: uc.category_id }))),
    };
}

// ---------------------------------------------------------------------
// Výpočet
// ---------------------------------------------------------------------

/**
 * Spočítá stav všech achievementů.
 * Vrací { cards, completed, unlockedKeys, unlockedCount, totalCount }.
 */
export function computeAchievements({ watches, universes, items, categories, links }) {
    // --- Průchod zhlédnutími v čase: první zhlédnutí, čas, dny, opakování ---
    const firstWatched = new Map();       // tmdb_id → datum prvního zhlédnutí
    const watchCount = new Map();         // tmdb_id → počet zhlédnutí
    const perDay = new Map();             // datum → počet zhlédnutí
    const reachDates = { distinctFilms: [], hours: [], bestDay: [], mostRewatched: [] };
    let minutes = 0;
    let bestDay = 0;
    let mostRewatched = 0;

    for (const w of watches) {
        const date = w.watched_on;

        if (!firstWatched.has(w.tmdb_id)) {
            firstWatched.set(w.tmdb_id, date);
            reachDates.distinctFilms.push(date);          // n-tý film viděn v den `date`
        }

        // „Seen before“ (bez data) se do času ani do Marathonu nepočítá – jinak by doplnění
        // stovek starých filmů za jeden večer odemklo Marathon i Screen Time
        if (!w.seen_before) {
            const before = Math.floor(minutes / 60);
            minutes += w.film?.runtime ?? 0;
            for (let h = before + 1; h <= Math.floor(minutes / 60); h++) reachDates.hours.push(date);

            const dayCount = (perDay.get(date) ?? 0) + 1;
            perDay.set(date, dayCount);
            if (dayCount > bestDay) {
                bestDay = dayCount;
                reachDates.bestDay.push(date);            // poprvé `bestDay` filmů za den
            }
        }

        const count = (watchCount.get(w.tmdb_id) ?? 0) + 1;
        watchCount.set(w.tmdb_id, count);
        if (count > mostRewatched) {
            mostRewatched = count;
            reachDates.mostRewatched.push(date);
        }
    }

    // --- Dokončené kolekce (všechny povinné filmy viděné) ---
    const requiredByUniverse = new Map();
    for (const item of items) {
        if (item.is_optional) continue;
        const list = requiredByUniverse.get(item.universe_id) ?? [];
        list.push(item.tmdb_id);
        requiredByUniverse.set(item.universe_id, list);
    }

    const completed = [];                 // { universe, date, size } seřazené podle data dokončení
    for (const universe of universes) {
        const required = requiredByUniverse.get(universe.id) ?? [];
        if (required.length === 0 || !required.every((id) => firstWatched.has(id))) continue;
        const date = required.map((id) => firstWatched.get(id)).sort().at(-1);
        completed.push({ universe, date, size: required.length });
    }
    completed.sort((a, b) => a.date.localeCompare(b.date));
    reachDates.completedCollections = completed.map((c) => c.date);

    const values = {
        totalWatches: watches.length,
        distinctFilms: firstWatched.size,
        hours: Math.floor(minutes / 60),
        bestDay,
        mostRewatched,
        completedCollections: completed.length,
    };

    // --- Karty achievementů ---
    const cards = ACHIEVEMENTS.map((a) => buildCard({
        key: a.key,
        icon: a.icon,
        tiers: a.tiers,
        value: values[a.measure],
        reached: reachDates[a.measure],
    }));

    // Pathfinder – dokončené cesty; úrovně nad počet cest nemají smysl (jako u fanoušků)
    const pathCount = universes.filter((u) => u.kind === "path" && requiredByUniverse.has(u.id)).length;
    if (pathCount > 0) {
        const donePaths = completed.filter((c) => c.universe.kind === "path");
        cards.push(buildCard({
            key: "pathfinder",
            icon: "🧭",
            tiers: scaledTiers(PATHFINDER_TIERS, pathCount),
            value: donePaths.length,
            reached: donePaths.map((c) => c.date),
        }));
    }

    // Auteur – dokončené kolekce režisérů (V4.3.5), stejně jako Pathfinder
    const directorCount = universes.filter((u) => u.kind === "director" && requiredByUniverse.has(u.id)).length;
    if (directorCount > 0) {
        const doneDirectors = completed.filter((c) => c.universe.kind === "director");
        cards.push(buildCard({
            key: "auteur",
            icon: "🎥",
            tiers: scaledTiers(AUTEUR_TIERS, directorCount),
            value: doneDirectors.length,
            reached: doneDirectors.map((c) => c.date),
        }));
    }

    // Starstruck – dokončené kolekce herců (V4.6), stejně jako Auteur
    const actorCount = universes.filter((u) => u.kind === "actor" && requiredByUniverse.has(u.id)).length;
    if (actorCount > 0) {
        const doneActors = completed.filter((c) => c.universe.kind === "actor");
        cards.push(buildCard({
            key: "starstruck",
            icon: "🌟",
            tiers: scaledTiers(STARSTRUCK_TIERS, actorCount),
            value: doneActors.length,
            reached: doneActors.map((c) => c.date),
        }));
    }

    // Fanoušci kategorií – jen kategorie, které mají nějakou kolekci
    for (const category of categories) {
        const inCategory = new Set(links.filter((l) => l.category_id === category.id).map((l) => l.universe_id));
        const collectionCount = universes.filter((u) => inCategory.has(u.id) && requiredByUniverse.has(u.id)).length;
        if (collectionCount === 0) continue;

        const done = completed.filter((c) => inCategory.has(c.universe.id));
        cards.push(buildCard({
            key: `fan-${category.slug}`,
            icon: CATEGORY_ICONS[category.slug] ?? "⭐",
            tiers: scaledTiers(CATEGORY_FAN_TIERS, collectionCount),
            value: done.length,
            reached: done.map((c) => c.date),
            category,
        }));
    }

    // Klíče odemčených úrovní a dokončených kolekcí (pro oznámení „nově odemčeno“)
    const unlockedKeys = new Set();
    let unlockedCount = 0;
    let totalCount = 0;
    for (const card of cards) {
        card.tiers.forEach((tier) => {
            totalCount++;
            if (tier.unlockedOn) {
                unlockedCount++;
                unlockedKeys.add(`${card.key}:${tier.threshold}`);
            }
        });
    }
    for (const c of completed) unlockedKeys.add(`complete:${c.universe.slug}`);

    const result = { cards, completed, unlockedKeys, unlockedCount, totalCount, values };
    result.xp = computeXp(result);
    result.level = levelFromXp(result.xp.total);
    return result;
}

// ---------------------------------------------------------------------
// XP a úrovně
// ---------------------------------------------------------------------

/** Kolik XP dává která aktivita (V3.6.1). */
export const XP_RULES = {
    newFilm: 10,                       // poprvé viděný film
    rewatch: 3,                        // každé další zhlédnutí
    collectionPerFilm: 10,             // dokončená kolekce: 10 XP za každý povinný film (malá kolekce = málo XP)
    tier: [25, 50, 100, 200, 400, 800], // úroveň achievementu: Bronze, Silver, Gold, Platinum, Diamond, Legend
};

/** Filmové tituly podle úrovně: [od úrovně, titul]. */
export const LEVEL_TITLES = [
    [1, "Extra"],
    [3, "Stand-in"],
    [5, "Stunt Double"],
    [7, "Supporting Actor"],
    [10, "Lead Actor"],
    [13, "Director"],
    [16, "Producer"],
    [20, "Studio Head"],
    [25, "Legend"],
];

/**
 * XP potřebné k dosažení úrovně (V3.6.1, upraveno ve V3.6.1.1): 110 · (úroveň − 1)^2,07, zaokrouhleno na 50.
 * 2 → 100, 3 → 450, 5 → 1 950, 10 → 10 400, 15 → 25 950, 20 → 48 800, 25 (Legend) → 79 150.
 * Zhruba: 100 filmů ≈ úroveň 5, 500 filmů ≈ úroveň 9–10, Legend ≈ 4 500–5 000 filmů.
 */
export function xpForLevel(level) {
    if (level <= 1) return 0;
    return Math.round((110 * (level - 1) ** 2.07) / 50) * 50;
}

/** Rozpad XP podle zdroje + součet. */
export function computeXp({ values, completed, cards }) {
    const films = values.distinctFilms * XP_RULES.newFilm;
    const rewatches = (values.totalWatches - values.distinctFilms) * XP_RULES.rewatch;
    const collections = completed.reduce((sum, c) => sum + (c.size ?? 0) * XP_RULES.collectionPerFilm, 0);
    let achievements = 0;
    for (const card of cards) {
        card.tiers.forEach((tier, index) => {
            if (tier.unlockedOn) achievements += XP_RULES.tier[Math.min(index, XP_RULES.tier.length - 1)];
        });
    }
    return { films, rewatches, collections, achievements, total: films + rewatches + collections + achievements };
}

/** Úroveň, titul a postup k další úrovni. */
export function levelFromXp(xp) {
    let level = 1;
    while (xp >= xpForLevel(level + 1)) level++;
    const titleEn = [...LEVEL_TITLES].reverse().find(([from]) => level >= from)[1];
    // titul v jazyce aplikace (V4.2) – klíč levelTitle_LeadActor…, jinak anglicky
    const title = TEXTS[`levelTitle_${titleEn.replace(/[^A-Za-z]/g, "")}`] ?? titleEn;
    const floor = xpForLevel(level);
    const next = xpForLevel(level + 1);
    return {
        level,
        title,
        xp,
        intoLevel: xp - floor,            // XP v rámci aktuální úrovně
        levelSize: next - floor,          // kolik XP má celá úroveň
        toNext: next - xp,
        progress: Math.floor(((xp - floor) / (next - floor)) * 100),
    };
}

/**
 * Karta jednoho achievementu: úrovně s datem odemčení a postup k další úrovni.
 * `reached[n - 1]` = datum, kdy hodnota poprvé dosáhla n.
 */
function buildCard({ key, icon, tiers, value, reached, category = null }) {
    const tierStates = tiers.map((threshold, index) => ({
        threshold,
        label: tierLabel(index, tiers.length),
        unlockedOn: value >= threshold ? (reached[threshold - 1] ?? null) : null,
    }));
    const next = tierStates.find((t) => !t.unlockedOn) ?? null;
    const unlockedTiers = tierStates.filter((t) => t.unlockedOn).length;
    return {
        key,
        icon,
        category,
        value,
        tiers: tierStates,
        unlockedTiers,
        next,                         // další úroveň (null = vše odemčeno)
        complete: next === null,
    };
}

// ---------------------------------------------------------------------
// Oznámení o nově odemčených
// ---------------------------------------------------------------------

const storageKey = (userId) => `mmd-achievements-${userId}`;

function loadSeen(userId) {
    try {
        const raw = localStorage.getItem(storageKey(userId));
        return raw ? new Set(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}

function saveSeen(userId, keys) {
    try {
        localStorage.setItem(storageKey(userId), JSON.stringify([...keys]));
    } catch {
        // bez úložiště se oznámení prostě neukážou
    }
}

/**
 * Spočítá achievementy a vrátí klíče, které jsou nově odemčené od minula.
 * Napoprvé (v tomto prohlížeči) jen zapamatuje stav – žádná lavina oznámení.
 */
export async function refreshAchievements(userId) {
    const result = computeAchievements(await fetchAchievementData());
    const seen = loadSeen(userId);
    saveSeen(userId, result.unlockedKeys);
    if (!seen) return { result, fresh: [] };
    return { result, fresh: [...result.unlockedKeys].filter((key) => !seen.has(key)) };
}

/** Po zobrazení stránky s achievementy: aktuální stav je „viděný“. */
export function markSeen(userId, unlockedKeys) {
    saveSeen(userId, unlockedKeys);
}
