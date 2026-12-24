// Karta „Filling the catalog“ v admin panelu (záložka Collections, V4.12.2): průběh hromadného
// doplňování z TMDB, spuštění a pozastavení, cíl a naposledy přidané filmy s možností vyřadit.

import { clearDataCache } from "../cache.js";
import { controlFill, fetchFillStatus, fillState, removeFilled, FILL_MAX_TARGET } from "../catalog-fill.js";
import { LOCALE, TEXTS, format } from "../texts.js";
import { h, mount, toast, yearOf } from "../dom.js";
import { ago } from "./admin-series.js";

const TARGETS = [10000, 12000, 14000, FILL_MAX_TARGET];
const RELOAD_MS = 60_000;
const ICONS = { idle: "🎬", running: "⏳", paused: "⏸", done: "✓" };
const TITLES = { idle: "adminFillIdle", running: "adminFillRunning", paused: "adminFillPaused", done: "adminFillDone" };
const REMOVE_ERRORS = { "in-collection": "adminFillInCollection", "in-use": "adminFillInUse", "not-filled": "adminFillNotFilled" };

export function fillPanel() {
    const panel = h("section", { class: "admin-refresh admin-fill" });
    // Části karty zůstávají na stránce, překresluje se jen jejich obsah – hledání tak neztratí kurzor
    const status = h("div", { class: "admin-fill__status", "aria-live": "polite" });
    const list = h("ul", { class: "admin-fill__films" });
    let data = null;
    let query = "";
    let request = 0;
    let typing;

    const search = h("input", {
        class: "admin-input", type: "search", placeholder: TEXTS.adminFillSearch, "aria-label": TEXTS.adminFillSearch,
        onInput: () => {
            clearTimeout(typing);
            typing = setTimeout(() => { query = search.value.trim(); load(); }, 300);
        },
    });
    const recent = h("details", { class: "admin-refresh__missing" },
        h("summary", {}, TEXTS.adminFillRecent),
        h("p", { class: "hint" }, TEXTS.adminFillRecentHint),
        search, list);

    async function load() {
        const current = ++request;
        const fresh = await fetchFillStatus(query).catch(() => null);
        if (current !== request || !fresh) return;           // starší odpověď / databáze bez migrace V4.12.2
        data = fresh;
        if (!status.isConnected) mount(panel, status, recent);
        render();
    }

    async function control(running, target) {
        try {
            await controlFill(running, target);
            toast(running ? TEXTS.adminFillStarted : TEXTS.adminFillStopped);
        } catch (error) {
            toast(format("errorGeneric", error.message), "error");
        }
        await load();
    }

    async function remove(film, button) {
        if (!window.confirm(format("adminFillConfirmRemove", film.title))) return;
        button.disabled = true;
        try {
            const result = await removeFilled(film.tmdb_id);
            if (result === "removed") {
                clearDataCache();
                toast(format("adminFillRemoved", film.title));
            } else {
                toast(TEXTS[REMOVE_ERRORS[result]], "error");
            }
        } catch (error) {
            toast(format("errorGeneric", error.message), "error");
        }
        await load();
    }

    function render() {
        const number = (value) => value.toLocaleString(LOCALE);
        const { phase, percent, left, hours } = fillState(data);
        const running = phase === "running";
        const target = h("select", { class: "admin-input admin-fill__target", "aria-label": TEXTS.adminFillTarget },
            [...new Set([...TARGETS, data.target])].sort((a, b) => a - b).map((value) =>
                h("option", { value, selected: value === data.target }, format("adminFillTargetOption", number(value)))));
        const details = [
            format("adminFillCount", number(data.total), number(data.target)),
            running && left > 0 ? format("adminFillLeft", hours) : null,
            data.last_run_at ? format("adminFillLast", ago(data.last_run_at), data.last_added) : null,
        ].filter(Boolean);

        mount(status,
            h("div", { class: "admin-series__quiet" },
                h("span", {}, `${ICONS[phase]} ${TEXTS[TITLES[phase]]}`),
                h("span", { class: "muted" }, details.join(" · ")),
                h("span", { class: "admin-fill__actions" },
                    running ? null : target,
                    h("button", {
                        class: "btn btn--small", type: "button",
                        onClick: (event) => {
                            event.currentTarget.disabled = true;
                            control(!running, running ? null : Number(target.value));
                        },
                    }, running ? TEXTS.adminFillPause : phase === "idle" ? TEXTS.adminFillStart : TEXTS.adminFillContinue)),
                phase === "idle" ? null : h("div", {
                    class: "progress progress--large admin-fill__bar", role: "progressbar",
                    "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": percent, "aria-label": TEXTS.adminFillRunning,
                }, h("div", { class: "progress__bar", style: `width: ${percent}%` }))),
            data.last_error ? h("p", { class: "hint" }, format("adminFillError", data.last_error)) : null);

        recent.hidden = data.added === 0;
        mount(list, data.films.length === 0
            ? h("li", { class: "muted" }, TEXTS.adminFillNothing)
            : data.films.map((film) => h("li", {},
                h("a", { href: `#/film/${film.tmdb_id}` }, film.title),
                h("span", { class: "muted" }, yearOf(film.release_date)),
                h("button", {
                    class: "btn btn--small btn--danger", type: "button",
                    "aria-label": format("adminFillRemoveFilm", film.title),
                    onClick: (event) => remove(film, event.currentTarget),
                }, TEXTS.adminFillRemove))));
    }

    // Průběh se obnovuje sám, dokud je panel otevřený
    function schedule() {
        setTimeout(async () => {
            if (!panel.isConnected) return;
            if (data?.running && !document.hidden) await load();
            schedule();
        }, RELOAD_MS);
    }
    load();
    schedule();
    return panel;
}
