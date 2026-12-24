// Automatické řazení filmů do kolekcí osob a studií v admin panelu (V4.6).
//
//   filingPanel()        – záložka Collections: po otevření zařadí nové filmy (např. z balíčku) a ukáže
//                          návrhy po kolekcích; tlačítko propojí kolekce s osobami a studii v TMDB,
//   sourcesPanel(universe) – editor kolekce: odkud se plní (režisér, herec, studio) a jestli se
//                          nové filmy přidávají rovnou, nebo jen navrhují.
// O zařazení rozhoduje Edge Function admin (fileNewFilms), tady je jen vykreslení.

import {
    fetchFiling, decideSuggestions, linkCollections, fetchSources, addSource, setSourceMode, removeSource,
    searchPeople, searchCompanies,
} from "../admin.js";
import { groupSuggestions } from "../filing.js";
import { TEXTS, format, movies, collections } from "../texts.js";
import { h, mount, poster, yearOf, toast } from "../dom.js";

const ROLES = [["director", "kindDirectorOption"], ["actor", "kindActorOption"], ["studio", "kindStudio"]];
const failed = (error) => toast(format("errorGeneric", error.message), "error");

/** Spustí akci s vypnutými tlačítky; po chybě je zase zapne. Vrací, jestli se povedla. */
async function withButtons(buttons, action) {
    buttons.forEach((b) => { b.disabled = true; });
    try {
        await action();
        return true;
    } catch (error) {
        failed(error);
        buttons.forEach((b) => { b.disabled = false; });
        return false;
    }
}

// =====================================================================
// Panel na záložce Collections
// =====================================================================

export function filingPanel() {
    const panel = h("section", { class: "admin-series admin-filing", "aria-live": "polite" });
    const open = new Set();             // rozbalené kolekce (zůstanou i po překreslení)
    let data = null;
    let unsure = [];                    // kolekce, u kterých osobu / studio potvrdí agent
    let progress = null;                // text průběhu propojování

    async function load() {
        data = null;
        try {
            // Funkce zařadí nejvýš 40 filmů najednou – po velkém balíčku se volá, dokud jich ubývá
            const filed = [];
            let left;
            do {
                left = data?.left ?? Infinity;
                data = await fetchFiling();
                filed.push(...data.filed);
            } while (data.left > 0 && data.left < left);
            if (filed.length > 0) toast(format("adminFilingFiled", filedText(filed)));
        } catch (error) {
            mount(panel);               // starší verze funkce – panel se neukáže
            console.warn("filing:", error.message);
            return;
        }
        render();
    }

    async function link() {
        let after = 0;
        let done = 0;
        unsure = [];
        try {
            do {
                progress = format("adminFilingLinking", done, data.unlinked);
                render();
                const result = await linkCollections(after);
                done += result.linked.length + result.unsure.length;
                unsure.push(...result.unsure);
                after = result.after;
            } while (after !== null);
            toast(format("adminFilingLinked", collections(done - unsure.length)));
        } catch (error) {
            failed(error);              // co se stihlo, zůstane uložené – tlačítko pokračuje ve zbytku
        }
        progress = null;
        await load();
    }

    function render() {
        if (!data.ready) {
            mount(panel);               // databáze ještě nemá migraci V4.6
            return;
        }
        const groups = groupSuggestions(data.suggestions);
        const linkButton = data.unlinked > 0
            ? h("button", { class: "btn btn--small", type: "button", disabled: progress !== null, onClick: link },
                progress ?? format("adminFilingLink", collections(data.unlinked)))
            : null;

        if (groups.length === 0 && unsure.length === 0) {
            mount(panel, h("div", { class: "admin-series__quiet" },
                h("span", {}, data.unlinked > 0 ? `🔗 ${TEXTS.adminFilingNotLinked}` : `✓ ${TEXTS.adminFilingQuiet}`),
                data.left > 0 ? h("span", { class: "muted" }, format("adminFilingLeft", movies(data.left))) : null,
                linkButton));
            return;
        }
        mount(panel,
            h("div", { class: "section-title admin-series__title" },
                h("h2", {}, TEXTS.adminFilingTitle, " ",
                    h("span", { class: "nav__badge admin-series__count" }, String(data.suggestions.length))),
                h("span", { class: "admin-series__actions" }, linkButton)),
            h("p", { class: "hint" }, TEXTS.adminFilingHint),
            unsure.length > 0 ? h("div", { class: "admin-filing__unsure" },
                h("h3", {}, TEXTS.adminFilingUnsure),
                h("p", { class: "hint" }, TEXTS.adminFilingUnsureHint),
                h("ul", { class: "admin-requests" }, unsure.map(unsureRow))) : null,
            groups.map(groupBox));
    }

    /** Nejasná kolekce: kandidáti z filmů, které v ní jsou. */
    function unsureRow(entry) {
        const buttons = entry.candidates.map((candidate) => h("button", {
            class: "btn btn--small", type: "button",
            onClick: () => withButtons(buttons, async () => {
                await addSource(entry.id, entry.kind, candidate.tmdb_id);
                toast(format("adminSourceAdded", candidate.name));
                unsure = unsure.filter((u) => u !== entry);
                await load();
            }),
        }, format("adminFilingCandidate", candidate.name, candidate.films, entry.sample)));
        return h("li", { class: "admin-request" },
            h("div", { class: "admin-filing__row" },
                h("strong", {}, entry.name),
                h("a", { class: "btn btn--small", href: `#/admin/collection/${entry.slug}` }, TEXTS.adminEdit)),
            entry.candidates.length > 0
                ? h("div", { class: "admin-request__actions" }, buttons)
                : h("p", { class: "hint" }, TEXTS.adminFilingNoCandidate));
    }

    /** Návrhy jedné kolekce – sbalené, ať je přehled krátký i se stovkami návrhů. */
    function groupBox(group) {
        const decide = (items, add, buttons) => withButtons(buttons, async () => {
            await decideSuggestions(items.map((s) => s.id), add, group.universe.name);
            const what = items.length === 1 ? items[0].film.title : movies(items.length);
            toast(add ? format("adminSeriesAdded", what, group.universe.name) : format("adminSeriesDismissedOne", what));
            const ids = new Set(items.map((s) => s.id));
            data.suggestions = data.suggestions.filter((s) => !ids.has(s.id));
            render();
        });
        const pair = (items, addText, dismissText) => {
            const add = h("button", { class: "btn btn--small btn--primary", type: "button" }, addText);
            const dismiss = h("button", { class: "btn btn--small", type: "button" }, dismissText);
            add.addEventListener("click", () => decide(items, true, [add, dismiss]));
            dismiss.addEventListener("click", () => decide(items, false, [add, dismiss]));
            return h("div", { class: "admin-request__actions" }, add, dismiss);
        };
        const slug = group.universe.slug;
        const box = h("details", { class: "panel-details admin-filing__group", open: open.has(slug) },
            h("summary", {}, h("strong", {}, group.universe.name), " ", h("span", { class: "muted" }, movies(group.items.length))),
            group.items.length > 1 ? pair(group.items, TEXTS.adminFilingAddAll, TEXTS.adminSeriesDismissAll) : null,
            h("ul", { class: "admin-requests" }, group.items.map((s) => h("li", { class: "admin-request admin-series__item" },
                h("div", { class: "admin-series__film" },
                    poster(s.film.poster_path, s.film.title, "req-film__poster", false, "tiny"),
                    h("span", { class: "req-wanted__info" },
                        h("a", { href: `#/film/${s.tmdb_id}` }, h("strong", {}, s.film.title)),
                        h("span", { class: "muted" }, [yearOf(s.film.release_date) || TEXTS.requestsSeriesNoDate,
                            format(`adminFilingBecause_${s.role}`, s.source_name)].join(" · ")))),
                pair([s], TEXTS.adminSeriesAdd, TEXTS.adminSeriesDismiss)))));
        box.addEventListener("toggle", () => (box.open ? open.add(slug) : open.delete(slug)));
        return box;
    }

    load();
    return panel;
}

/** „Inception → Christopher Nolan, …“ (nejvýš tři, zbytek počtem). */
export function filedText(filed) {
    const shown = filed.slice(0, 3).map((f) => `${f.title} → ${f.universe}`).join(", ");
    return filed.length > 3 ? `${shown} +${filed.length - 3}` : shown;
}

// =====================================================================
// Zdroje kolekce v editoru
// =====================================================================

export function sourcesPanel(universe) {
    const panel = h("section", { class: "admin-form admin-sources", hidden: true });
    let sources = [];

    async function load() {
        try {
            sources = await fetchSources(universe.id);
        } catch (error) {
            console.warn("sources:", error.message);      // před migrací / starší funkce – panel zůstane skrytý
            return;
        }
        panel.hidden = false;
        render();
    }

    const role = h("select", { class: "admin-input admin-select", "aria-label": TEXTS.adminSourceRole },
        ROLES.map(([value, key]) => h("option", { value, selected: value === universe.kind }, TEXTS[key])));
    const input = h("input", {
        type: "search", class: "admin-input admin-input--grow",
        placeholder: TEXTS.adminSourceSearch, "aria-label": TEXTS.adminSourceSearch,
    });
    const submit = h("button", { class: "btn", type: "submit" }, TEXTS.adminSearch);
    const results = h("div", { class: "builder-results" });
    role.addEventListener("change", () => mount(results));

    async function search(event) {
        event.preventDefault();
        if (!input.value.trim()) return;
        const chosenRole = role.value;
        await withButtons([submit], async () => {
            const found = await (chosenRole === "studio" ? searchCompanies : searchPeople)(input.value);
            const buttons = found.map((item) => h("button", {
                class: "builder-result", type: "button",
                onClick: () => withButtons(buttons, async () => {
                    const { source, suggested } = await addSource(universe.id, chosenRole, item.id);
                    sources = [...sources.filter((s) => s.id !== source.id), source];
                    toast([format("adminSourceAdded", source.name), suggested > 0 ? format("adminSourceBacklog", movies(suggested)) : ""].join(" ").trim());
                    input.value = "";
                    mount(results);
                    render();
                }),
            }, h("strong", {}, item.name),
                h("span", { class: "muted" }, item.department !== undefined
                    ? [item.department, ...(item.known_for ?? [])].filter(Boolean).join(" · ") : item.country ?? "")));
            mount(results, found.length > 0 ? buttons : h("p", { class: "muted" }, TEXTS.adminNoResults));
        });
        submit.disabled = false;
    }

    function row(source) {
        const mode = h("select", { class: "admin-input admin-select", "aria-label": format("adminSourceMode", source.name) },
            ["auto", "suggest"].map((value) => h("option", { value, selected: source.mode === value }, TEXTS[`adminSourceMode_${value}`])));
        mode.addEventListener("change", async () => {
            const saved = await withButtons([mode], () => setSourceMode(source.id, mode.value, universe.name));
            mode.disabled = false;
            if (saved) {
                source.mode = mode.value;
                toast(TEXTS.adminSaved);
            } else {
                mode.value = source.mode;
            }
        });
        const remove = h("button", {
            class: "btn btn--small btn--danger", type: "button",
            onClick: () => withButtons([remove], async () => {
                await removeSource(source.id, universe.name);
                sources = sources.filter((s) => s !== source);
                render();
            }),
        }, TEXTS.adminSourceRemove);
        return h("li", { class: "admin-filing__row" },
            h("span", {}, h("strong", {}, source.name), " ", h("span", { class: "muted" }, TEXTS[ROLES.find(([r]) => r === source.role)[1]])),
            h("span", { class: "admin-sources__actions" }, mode, remove));
    }

    function render() {
        mount(panel,
            h("h2", { class: "admin-form__title" }, TEXTS.adminSourcesTitle),
            h("p", { class: "hint" }, TEXTS.adminSourcesHint),
            sources.length > 0 ? h("ul", { class: "admin-sources__list" }, sources.map(row)) : h("p", { class: "muted" }, TEXTS.adminSourcesEmpty),
            h("form", { class: "builder-picker", onSubmit: search }, h("div", { class: "admin-search" }, role, input, submit), results));
    }

    load();
    return panel;
}
