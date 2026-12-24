// Řádek „Movie data from TMDB“ v admin panelu (záložka Collections, V4.10): stáří nejstarších
// údajů, poslední obnova a filmy, které z TMDB zmizely. Když se obnova v databázi zpozdí,
// panel při otevření sám obnoví jednu dávku.

import { clearDataCache } from "../cache.js";
import { fetchRefreshStatus, runRefresh } from "../tmdb-refresh.js";
import { TEXTS, format, movies } from "../texts.js";
import { h, mount, toast } from "../dom.js";
import { ago } from "./admin-series.js";

const ICONS = { ok: "✓", late: "⏳", danger: "⚠" };
const TITLES = { ok: "adminRefreshOk", late: "adminRefreshLate", danger: "adminRefreshDanger" };

export function refreshPanel() {
    const panel = h("section", { class: "admin-refresh", "aria-live": "polite" });
    let status = null;
    let busy = false;

    async function load() {
        status = await fetchRefreshStatus().catch(() => null);
        render();
    }

    async function run(quiet) {
        busy = true;
        render();
        try {
            const { refreshed, missing, failed } = await runRefresh();
            if (refreshed) clearDataCache();
            if (!quiet) {
                toast(refreshed + missing + failed === 0
                    ? TEXTS.adminRefreshNothing
                    : format("adminRefreshDone", movies(refreshed), missing, failed));
            }
        } catch (error) {
            if (!quiet) toast(format("errorGeneric", error.message), "error");
        }
        busy = false;
        await load();
    }

    function render() {
        if (!status) return mount(panel);                  // před migrací V4.10 se neukáže nic
        mount(panel,
            h("div", { class: `admin-series__quiet admin-refresh__line admin-refresh__line--${status.level}` },
                h("span", {}, `${ICONS[status.level]} ${TEXTS[TITLES[status.level]]}`),
                h("span", { class: "muted" },
                    format("adminRefreshAge", status.days), " · ",
                    format("adminRefreshLast", ago(status.checkedAt))),
                h("button", { class: "btn btn--small", type: "button", disabled: busy, onClick: () => run(false) },
                    busy ? TEXTS.adminRefreshRunning : TEXTS.adminRefreshNow)),
            status.missing.length > 0
                ? h("details", { class: "admin-refresh__missing" },
                    h("summary", {}, format("adminRefreshMissing", status.missing.length)),
                    h("p", { class: "hint" }, TEXTS.adminRefreshMissingHint),
                    h("ul", {}, status.missing.map((film) =>
                        h("li", {}, h("a", { href: `#/film/${film.tmdb_id}` }, film.title)))))
                : null);
    }

    load().then(() => { if (status && status.level !== "ok") run(true); });
    return panel;
}
