// „Naskoč zpět“ (V4.8) – filmy, které uživatel viděl už dávno a mohl by se k nim vrátit.
// Čistá logika, nic nevykresluje (views/jump-back.js).
//
// Film dostane body za ❤, za oblíbenou kolekci, za čas od posledního zhlédnutí a za to, že ho
// uživatel neviděl moc často. Od THRESHOLD bodů se může ukázat; když je takových víc, každý den
// se losuje (víc bodů = větší šance). Hodnocení se nepočítá – spousta lidí nehodnotí.

import { seededRandom } from "./today.js";

/** Od kolika bodů se film může ukázat. */
const THRESHOLD = 11;
/** Kolik filmů ukázat najednou. */
export const MAX_PICKS = 3;
/** Na kolik dní film schová „Teď ne“. */
const HIDE_DAYS = 30;

const FAVORITE_FILM = 4;
const FAVORITE_COLLECTION = 2;          // jednou, i když je film ve víc oblíbených kolekcích
const MONTHS_PER_POINT = 6;
const MAX_TIME_POINTS = 11;
const SEEN_BEFORE_POINTS = 4;           // „Viděno dřív“ bez data = jako před dvěma roky
/** Body podle počtu zhlédnutí: 1×, 2×, … 5×; víckrát 0. */
const COUNT_POINTS = [3, 2.5, 2, 1.5, 1];

/** Celé měsíce mezi dvěma daty „2026-12-24“ (budoucnost = 0). */
function fullMonths(from, to) {
    const [y1, m1, d1] = from.split("-").map(Number);
    const [y2, m2, d2] = to.split("-").map(Number);
    return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

/** Body jednoho filmu. lastWatchedOn = null → film je jen „Viděno dřív“. */
export function jumpBackScore({ lastWatchedOn, count, favorite, inFavoriteCollection }, today) {
    const time = lastWatchedOn
        ? Math.min(MAX_TIME_POINTS, Math.floor(fullMonths(lastWatchedOn, today) / MONTHS_PER_POINT))
        : SEEN_BEFORE_POINTS;
    return (favorite ? FAVORITE_FILM : 0)
        + (inFavoriteCollection ? FAVORITE_COLLECTION : 0)
        + time
        + (COUNT_POINTS[count - 1] ?? 0);
}

/**
 * Dnešní filmy: [{ film, universe, lastWatchedOn, favorite }], nejvýš MAX_PICKS.
 * catalog = buildCatalog() z today.js (jen vydané filmy), counts = Map tmdb_id → { count, lastWatchedOn },
 * favorites = { films, collections } (množiny čísel), hidden = množina filmů odložených přes „Teď ne“.
 * Každý film losuje sám za sebe, takže když jeden zmizí, ostatní zůstanou na místě.
 */
export function pickJumpBack({ catalog, counts, favorites, hidden, today, seed }) {
    const fromFavorites = new Set();
    for (const id of favorites.collections) {
        for (const item of catalog.itemsByUniverse.get(id) ?? []) fromFavorites.add(item.film.tmdb_id);
    }
    const drawn = [];
    for (const [id, { count, lastWatchedOn }] of counts) {
        const film = catalog.filmById.get(id);
        if (!film || hidden.has(id)) continue;
        const favorite = favorites.films.has(id);
        const score = jumpBackScore({ lastWatchedOn, count, favorite, inFavoriteCollection: fromFavorites.has(id) }, today);
        if (score < THRESHOLD) continue;
        // Losování podle vah bez vracení: náhodné číslo ^ (1 / váha), největší vyhrávají
        const luck = seededRandom(`${seed}|jump-back|${id}`)() ** (1 / (score - THRESHOLD + 1));
        drawn.push({ luck, pick: { film, universe: catalog.homeOf.get(id) ?? null, lastWatchedOn, favorite } });
    }
    return drawn
        .sort((a, b) => b.luck - a.luck || a.pick.film.tmdb_id - b.pick.film.tmdb_id)
        .slice(0, MAX_PICKS)
        .map(({ pick }) => pick);
}

/** Kolik celých let od posledního zhlédnutí (dřív než po roce se film nevrátí). Bez data null. */
export function yearsSince(date, today) {
    return date ? Math.floor(fullMonths(date, today) / 12) : null;
}

/** Do kterého dne film schovat po „Teď ne“ („2026-12-24“ → „2027-01-23“). */
export function hiddenUntil(today) {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + HIDE_DAYS);
    return date.toISOString().slice(0, 10);
}
