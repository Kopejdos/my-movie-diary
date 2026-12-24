// Obnova dat z TMDB (V4.10) – stav pro admin panel. Obnovu spouští každou hodinu databáze;
// když se zpozdí, pošťouchne ji i otevřený admin panel. Čistá logika – nic nevykresluje.

import { supabase } from "./supabase.js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const DAY = 86_400_000;
const LATE_DAYS = 45;           // obnova má proběhnout po 40 dnech – víc znamená, že se zpožďuje
const DANGER_DAYS = 150;        // TMDB dovoluje nejvýš 6 měsíců

/** Stáří nejstarších údajů: { days, level: "ok" | "late" | "danger" }. */
export function refreshState(oldest, now = Date.now()) {
    const days = oldest ? Math.max(0, Math.floor((now - Date.parse(oldest)) / DAY)) : 0;
    return { days, level: days >= DANGER_DAYS ? "danger" : days > LATE_DAYS ? "late" : "ok" };
}

/** { days, level, checkedAt, missing: [{ tmdb_id, title }] }, nebo null (databáze bez migrace V4.10). */
export async function fetchRefreshStatus() {
    const films = () => supabase.from("films");
    const [oldest, checked, missing] = await Promise.all([
        films().select("updated_at").is("tmdb_missing_at", null).order("updated_at").limit(1),
        films().select("refresh_checked_at").not("refresh_checked_at", "is", null)
            .order("refresh_checked_at", { ascending: false }).limit(1),
        films().select("tmdb_id, title").not("tmdb_missing_at", "is", null).order("title").limit(100),
    ]);
    if (oldest.error || checked.error || missing.error) return null;
    return {
        ...refreshState(oldest.data[0]?.updated_at),
        checkedAt: checked.data[0]?.refresh_checked_at ?? null,
        missing: missing.data,
    };
}

/** Obnoví jednu dávku filmů, které jsou na řadě; vrací { refreshed, missing, failed }. */
export async function runRefresh() {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/tmdb?action=refresh`, {
        method: "POST", headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    return body;
}
