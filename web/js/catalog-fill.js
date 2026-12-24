// Hromadné doplnění katalogu z TMDB (V4.12.2) – stav a ovládání pro admin panel. Filmy přidává
// databáze sama každých 10 minut (pg_cron → funkce tmdb, akce fill). Nic nevykresluje.

import { supabase } from "./supabase.js";

const FILMS_PER_HOUR = 120;             // 20 filmů každých 10 minut
export const FILL_MAX_TARGET = 16000;   // stejný strop hlídá databáze

/** { phase: "idle" | "running" | "paused" | "done", percent, left, hours } */
export function fillState({ running, target, total, started_at, finished_at }) {
    const left = Math.max(0, target - total);
    return {
        phase: running ? "running" : finished_at ? "done" : started_at ? "paused" : "idle",
        percent: Math.min(100, Math.floor((total / target) * 100)),
        left,
        hours: Math.ceil(left / FILMS_PER_HOUR),
    };
}

/** Stav a naposledy doplněné filmy (query = hledání v názvu), nebo null (databáze bez migrace V4.12.2). */
export async function fetchFillStatus(query = "") {
    const { data, error } = await supabase.rpc("catalog_fill_status", { p_query: query });
    return error ? null : data;
}

/** Spustí nebo pozastaví doplňování; target = nový cíl. */
export async function controlFill(running, target = null) {
    const { error } = await supabase.rpc("catalog_fill_control", { p_running: running, p_target: target });
    if (error) throw new Error(error.message);
}

/** Vyřadí doplněný film: "removed" | "in-collection" | "in-use" | "not-filled". */
export async function removeFilled(tmdbId) {
    const { data, error } = await supabase.rpc("catalog_fill_remove", { p_tmdb_id: tmdbId });
    if (error) throw new Error(error.message);
    return data;
}
