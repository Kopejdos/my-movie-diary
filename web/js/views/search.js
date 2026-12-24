// Obrazovka: vyhledávání filmů a kolekcí (#/search?q=…).
// Výsledky se počítají v prohlížeči při každém úhozu (logika v ../search.js). Když nic pořádně
// nesedí, nabídnou se podobné názvy (překlepy); popisy filmů hledá databáze chvilku po dopsání (V4.7).

import {
    fetchSearchData, fetchMyFilmCounts, fetchWatchlistIds,
    addWatch, removeLatestWatch, todayLocal, addSeenBefore, searchDescriptions,
} from "../data.js";
import {
    buildSearchIndex, parseQuery, searchFilms, searchCollections, searchGroups, filterByWatched,
    MAX_FILM_RESULTS, MAX_COLLECTION_RESULTS, normalize, similarNames, hasStrongMatch, descriptionSnippet,
} from "../search.js";
import { isSignedIn } from "../auth.js";
import { replaceQuery } from "../router.js";
import { setAccent } from "../theme.js";
import { loadPref, savePref } from "../prefs.js";
import { TEXTS, format, movies, collections, LOCALE } from "../texts.js";
import { listButton } from "./list-button.js";
import { watchlistStar, collectionPill, filmLink } from "./film-controls.js";
import { h, mount, poster, pill, yearOf, toast, loadingView, errorView } from "../dom.js";
import { universeCard } from "./universes.js";
import { watchStatus } from "./universe.js";
import { searchUsers } from "../social.js";
import { soonPill } from "./coming-soon.js";
import { fetchCommunityLists } from "../lists.js";
import { listGrid } from "./list-card.js";

const FILTERS = ["all", "unwatched", "watched"];

/** Popisy: pauza po dopsání, než se zeptá databáze (ms), a nejvíc zobrazených filmů. */
const DESCRIPTION_DELAY = 350;
const MAX_DESCRIPTION_RESULTS = 20;

export async function searchView(container, context) {
    const { query, isCurrent } = context;
    document.title = `${TEXTS.searchTitle} · ${TEXTS.appName}`;
    setAccent(null);
    const signedIn = isSignedIn();

    // Pole pro hledání je tu hned – data se načtou na pozadí
    const input = h("input", {
        class: "search-box__input",
        type: "search",
        name: "q",
        placeholder: TEXTS.searchPlaceholder,
        "aria-label": TEXTS.searchPlaceholder,
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
        enterkeyhint: "search",
        value: query.get("q") ?? "",
    });
    const clear = h("button", {
        class: "search-box__clear", type: "button",
        title: TEXTS.searchClear, "aria-label": TEXTS.searchClear,
    }, "×");
    const results = h("div", { class: "search-page", "aria-live": "polite" }, loadingView());

    mount(container,
        h("section", { class: "page-header" },
            h("h1", {}, TEXTS.searchTitle),
            h("div", { class: "search-box" },
                h("span", { class: "search-icon", "aria-hidden": "true" }),
                input,
                clear),
        ),
        results,
    );
    input.focus();

    // Veřejné seznamy komunity (V3.5.4) – načtou se vedle, hledání na ně nečeká
    const communityPromise = fetchCommunityLists();

    let data, counts, watchlist;
    const load = () => Promise.all([
        fetchSearchData(),
        fetchMyFilmCounts(signedIn),
        fetchWatchlistIds(signedIn),
    ]);
    try {
        [data, counts, watchlist] = await load();
    } catch (error) {
        if (!isCurrent()) return;
        mount(results, errorView(format("errorGeneric", error.message), () => searchView(container, context)));
        return;
    }
    if (!isCurrent()) return;

    const page = new SearchPage(results, buildSearchIndex(data.universes, data.items, data.otherFilms), counts, watchlist, signedIn);
    communityPromise.then((lists) => {
        if (!isCurrent() || lists.length === 0) return;
        page.lists = lists;
        if (page.text) page.render();
    });
    // Klik na příklad v nápovědě = jako by ho uživatel napsal
    page.onExample = (text) => {
        input.value = text;
        update();
        input.focus();
    };

    // Psaní: výsledky s malým zpožděním (plakáty neproblikávají), adresa se přepíše bez historie
    let timer = null;
    const update = () => {
        clear.hidden = input.value === "";
        clearTimeout(timer);
        timer = setTimeout(() => {
            const text = input.value.trim();
            replaceQuery(text ? { q: text } : {});
            page.search(text);
        }, 120);
    };
    input.addEventListener("input", update);
    input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            if (input.value) {
                input.value = "";
                update();
            } else {
                input.blur();
            }
        } else if (event.key === "Enter") {
            input.blur();          // na telefonu schová klávesnici, ať jsou vidět výsledky
        }
    });
    clear.addEventListener("click", () => {
        input.value = "";
        update();
        input.focus();
    });

    clear.hidden = input.value === "";
    page.search(input.value.trim());
}

/**
 * Výsledky hledání. Drží počty zhlédnutí a watchlist, takže +1 / −1
 * a hvězdička překreslí jen svůj řádek.
 */
class SearchPage {
    constructor(container, index, counts, watchlist, signedIn) {
        this.container = container;
        this.index = index;
        this.counts = counts;
        this.watchlist = watchlist;
        this.signedIn = signedIn;
        this.text = "";
        this.onExample = () => {};
        this.users = [];
        this.lists = [];            // veřejné seznamy komunity (V3.5.4)
        this.described = [];        // filmy podle popisu (V4.7); null = ještě se hledá
        this.snippets = new WeakMap();      // řádek → úryvek popisu
        this.entries = new Map(index.films.map((entry) => [entry.film.tmdb_id, entry]));
        this.filter = signedIn && FILTERS.includes(loadPref("searchFilter", "all"))
            ? loadPref("searchFilter", "all")
            : "all";
    }

    search(text) {
        this.text = text;
        this.users = [];
        this.described = text.length < 3 ? [] : null;
        this.render();
        this.searchUsers(text);
        this.searchDescriptions(text);
    }

    /** Popisy filmů (V4.7) – dotaz až po krátké pauze, odpověď na starší text se zahodí. */
    searchDescriptions(text) {
        clearTimeout(this.descriptionTimer);
        if (this.described !== null) return;
        this.descriptionTimer = setTimeout(async () => {
            const rows = await searchDescriptions(text);
            if (text !== this.text || !this.container.isConnected) return;
            this.described = rows;
            this.render();
        }, DESCRIPTION_DELAY);
    }

    /**
     * Uživatelé se hledají v databázi (jen veřejné profily) – výsledek dorazí později;
     * odpověď na starší dotaz se zahodí, když už uživatel píše dál.
     */
    async searchUsers(text) {
        const ticket = (this.userTicket = (this.userTicket ?? 0) + 1);
        if (text.trim().length < 2) return;
        try {
            const users = await searchUsers(text);
            if (ticket !== this.userTicket) return;
            this.users = users;
            if (users.length > 0) this.render();
        } catch (error) {
            console.warn("User search failed", error);
        }
    }

    render() {
        const query = parseQuery(this.text);
        if (!query) {
            mount(this.container, this.renderIntro());
            return;
        }

        const foundCollections = searchCollections(this.index, query);
        const foundGroups = searchGroups(this.index, query);
        const allFilms = searchFilms(this.index, query);
        // Překlepy (V4.7): jen když žádný název nesedí celými slovy
        const similar = hasStrongMatch(foundCollections, foundGroups, allFilms)
            ? { films: [], collections: [] }
            : similarNames(this.index, query);
        const known = new Set(foundCollections.map((r) => r.universe));
        const similarCollections = similar.collections.filter((u) => !known.has(u));
        const shownFilms = new Set(allFilms.map((r) => r.entry));
        const similarFilms = similar.films.filter((entry) => !shownFilms.has(entry)).map((entry) => ({ entry }));
        similarFilms.forEach((r) => shownFilms.add(r.entry));
        const described = this.describedFilms(shownFilms);

        const users = this.users ?? [];
        const lists = this.findLists(this.text);
        const searching = this.described === null ? h("p", { class: "hint search-more" }, TEXTS.searchDescriptionsLoading) : null;
        const found = [foundCollections, foundGroups, allFilms, similarCollections, similarFilms, described, users, lists];
        if (found.every((list) => list.length === 0)) {
            mount(this.container,
                searching ?? h("div", { class: "empty-filter" },
                    h("p", { style: "margin: 0 0 6px" }, format("searchNoResults", this.text)),
                    h("p", { class: "hint", style: "margin: 0" }, TEXTS.searchNoResultsHint)),
                this.requestLink());
            return;
        }
        this.filterShown = false;       // přepínač Vše / Neviděné / Viděné je jen u prvního oddílu filmů

        mount(this.container,
            foundCollections.length > 0
                ? [
                    h("div", { class: "section-title" },
                        h("h2", {}, TEXTS.searchCollections),
                        h("span", { class: "muted" }, collections(foundCollections.length))),
                    h("div", { class: "universe-grid universe-grid--search" },
                        foundCollections.slice(0, MAX_COLLECTION_RESULTS)
                            .map((r) => universeCard(r.universe, this.signedIn))),
                ]
                : null,
            foundGroups.length > 0 ? this.renderGroups(foundGroups.slice(0, MAX_COLLECTION_RESULTS)) : null,
            lists.length > 0
                ? [
                    h("div", { class: "section-title" },
                        h("h2", {}, TEXTS.searchLists),
                        h("span", { class: "muted" }, String(lists.length))),
                    listGrid(lists.slice(0, MAX_COLLECTION_RESULTS), { showAuthor: true }),
                ]
                : null,
            users.length > 0 ? this.renderUsers(users) : null,
            this.renderFilms(TEXTS.searchMovies, allFilms, MAX_FILM_RESULTS),
            similarCollections.length + similarFilms.length > 0 ? this.renderSimilar(similarCollections, similarFilms) : null,
            this.renderFilms(TEXTS.searchDescriptions, described, MAX_DESCRIPTION_RESULTS),
            searching,
            this.requestLink(),
        );
    }

    /** Filmy nalezené v popisu s úryvkem – bez těch, které už našel název. */
    describedFilms(shown) {
        return (this.described ?? [])
            .map((row) => ({ entry: this.entries.get(row.tmdb_id), overview: row.overview }))
            .filter((r) => r.entry && !shown.has(r.entry))
            .slice(0, MAX_DESCRIPTION_RESULTS)
            .map((r) => ({ entry: r.entry, snippet: descriptionSnippet(r.overview, this.text) }));
    }

    /** „Možná jsi myslel…“ (V4.7) – kolekce a filmy s podobným názvem. */
    renderSimilar(similarCollections, similarFilms) {
        return [
            h("div", { class: "section-title" }, h("h2", {}, TEXTS.searchSimilar)),
            similarCollections.length > 0
                ? h("div", { class: "universe-grid universe-grid--search" }, similarCollections.map((u) => universeCard(u, this.signedIn)))
                : null,
            ...(this.renderFilms(null, similarFilms, similarFilms.length) ?? []),
        ];
    }

    /**
     * Veřejné seznamy podle názvu, popisu nebo autora (V3.5.4) – všechna slova dotazu musí
     * sedět; nejzobrazovanější první (tak je vrací databáze).
     */
    findLists(text) {
        const words = normalize(text).split(" ").filter((w) => w.length > 0);
        if (words.length === 0 || this.lists.length === 0) return [];
        return this.lists.filter((list) => {
            const haystack = normalize(`${list.title} ${list.description ?? ""} ${list.username}`);
            return words.every((w) => haystack.includes(w));
        });
    }

    /** „Can't find a movie? Request it“ (V3.5.1) – odkaz na požadavky s předvyplněným dotazem. */
    requestLink() {
        const href = this.signedIn
            ? `#/requests?q=${encodeURIComponent(this.text.trim())}`
            : "#/login";
        return h("p", { class: "search-request" },
            TEXTS.searchRequestQuestion, " ",
            h("a", { href }, this.signedIn ? TEXTS.searchRequestLink : TEXTS.searchRequestSignIn));
    }

    /** Série uvnitř kolekcí (V3.0.1) – odkaz otevře kolekci v pohledu „By series“ na dané sérii. */
    renderGroups(groups) {
        return [
            h("div", { class: "section-title" },
                h("h2", {}, TEXTS.searchGroups),
                h("span", { class: "muted" }, String(groups.length))),
            h("div", { class: "group-results" },
                groups.map((g) => {
                    const href = `#/collection/${g.universe.slug}?view=groups&group=${encodeURIComponent(g.franchise)}`;
                    const link = h("a", { class: "group-result", href },
                        h("span", { class: "group-result__dot", "aria-hidden": "true" }),
                        h("span", { class: "group-result__info" },
                            h("strong", {}, g.franchise),
                            h("span", { class: "muted" }, `${g.universe.name} · ${movies(g.count)}`)),
                        h("span", { class: "group-result__arrow", "aria-hidden": "true" }, "›"));
                    if (g.universe.color) link.style.setProperty("--c", g.universe.color);
                    return link;
                })),
        ];
    }

    /**
     * Lidé – odkaz na #/u/<nick>. Veřejné profily a přátelé s datem registrace,
     * soukromý účet (jen přesný nick) jako „Private profile“; přítel má pilulku (V3.4.1).
     */
    renderUsers(users) {
        const meta = (u) => u.visible && u.memberSince
            ? format("publicMemberSince", new Date(u.memberSince).toLocaleDateString(LOCALE, { month: "long", year: "numeric" }))
            : `🔒 ${TEXTS.friendsPrivateEyebrow}`;
        const badge = (u) => ({
            friend: `✓ ${TEXTS.friendsIsFriend}`, incoming: TEXTS.friendsBadgeIncoming, outgoing: TEXTS.friendsRequestSent,
        })[u.friendship] ?? null;
        return [
            h("div", { class: "section-title" },
                h("h2", {}, TEXTS.searchUsers),
                h("span", { class: "muted" }, String(users.length))),
            h("div", { class: "user-results" },
                users.map((u) => h("a", { class: "user-result", href: `#/u/${encodeURIComponent(u.username)}` },
                    h("span", { class: "user-result__avatar", "aria-hidden": "true" }, u.username.charAt(0).toUpperCase()),
                    h("span", { class: "user-result__info" },
                        h("strong", {}, `@${u.username}`),
                        h("span", { class: "muted" }, meta(u))),
                    badge(u) ? h("span", { class: "pill user-result__badge" }, badge(u)) : null))),
        ];
    }

    /** Prázdné pole – nápověda s příklady (klikací). */
    renderIntro() {
        const example = (text) => h("button", {
            class: "chip", type: "button", onClick: () => this.onExample(text),
        }, text);

        return h("div", { class: "search-intro" },
            h("p", { class: "muted", style: "margin: 0 0 12px" },
                format("searchIntro", movies(this.index.films.filter((e) => !e.upcoming).length), collections(this.index.collections.length))),
            h("div", { class: "chips chips--wrap" }, TEXTS.searchExamples.map(example)),
            h("p", { class: "hint", style: "margin: 14px 0 0" }, TEXTS.searchShortcutHint),
        );
    }

    /** Oddíl s filmy: nadpis (null = bez něj), přepínač filtru u prvního oddílu a řádky. */
    renderFilms(title, results, limit) {
        if (results.length === 0) return null;
        const films = filterByWatched(results, this.filter, this.counts);
        const first = !this.filterShown;
        if (films.length === 0 && !first) return null;
        this.filterShown = true;
        const shown = films.slice(0, limit);
        return [
            title ? h("div", { class: "section-title" },
                h("h2", {}, title),
                h("span", { class: "muted" }, movies(films.length))) : null,
            this.signedIn && first ? this.renderFilter() : null,
            h("ol", { class: "film-list" },
                shown.length > 0
                    ? shown.map((r) => this.renderRow(r.entry, r.snippet))
                    : h("li", { class: "empty-filter" }, TEXTS.searchFilterEmpty)),
            films.length > shown.length
                ? h("p", { class: "hint search-more" }, format("searchMore", shown.length, films.length))
                : null,
        ];
    }

    /** All / Unwatched / Watched – pamatuje se. */
    renderFilter() {
        const labels = { all: TEXTS.searchFilterAll, unwatched: TEXTS.searchFilterUnwatched, watched: TEXTS.searchFilterWatched };
        return h("div", { class: "toolbar" },
            h("div", { class: "segmented", role: "group" },
                FILTERS.map((value) => h("button", {
                    class: `segmented__option${this.filter === value ? " segmented__option--active" : ""}`,
                    type: "button",
                    "aria-pressed": String(this.filter === value),
                    onClick: () => {
                        this.filter = value;
                        savePref("searchFilter", value);
                        this.render();
                    },
                }, labels[value]))),
        );
    }

    /** Řádek filmu: plakát, název, rok, kolekce, stav a ovládání. */
    renderRow(entry, snippet = null) {
        const row = h("li", { class: "film film--search" });
        if (snippet) this.snippets.set(row, snippet);
        this.fillRow(row, entry);
        return row;
    }

    fillRow(row, entry, busy = false) {
        const { film } = entry;
        const info = this.counts.get(film.tmdb_id);
        const count = info?.count ?? 0;
        const upcoming = entry.upcoming;      // Coming soon (V3.3) – jen watchlist, bez počítadla
        row.className = `film film--search${count > 0 ? " film--watched" : ""}${upcoming ? " film--upcoming" : ""}`;

        mount(row,
            filmLink(film, poster(film.poster_path, film.title, "film__poster", false, "small"), "film-open film-open--poster"),
            h("div", { class: "film__info" },
                h("h3", { class: "film__title" }, filmLink(film, film.title)),
                h("div", { class: "film__meta" },
                    upcoming ? soonPill(film) : pill(yearOf(film.release_date)),
                    film.runtime ? pill(format("minutes", film.runtime)) : null,
                    entry.universes.map((u) => collectionPill(u)),
                    entry.other ? h("span", { class: "pill pill--other" }, TEXTS.otherMovieBadge) : null,
                ),
                this.snippets.has(row)
                    ? h("p", { class: "film__snippet" }, this.snippets.get(row).map((part) => part.match
                        ? h("mark", { class: "admin-mark" }, part.text)
                        : part.text))
                    : null,
                this.signedIn && !upcoming
                    ? h("p", { class: "film__status" },
                        count > 0
                            ? watchStatus(count, info.lastWatchedOn)
                            : [TEXTS.notWatched, " · ",
                                h("button", {
                                    class: "link-button film__seen", type: "button", disabled: busy,
                                    title: TEXTS.seenBeforeHint,
                                    onClick: () => this.seenBefore(row, entry),
                                }, TEXTS.seenBeforeAsk)])
                    : null,
            ),
            this.signedIn
                ? h("div", { class: "film__actions" },
                    listButton(entry.film),
                    watchlistStar(entry.film, this.watchlist),
                    upcoming ? null : this.renderCounter(row, entry, count, busy))
                : null,
        );
    }

    renderCounter(row, entry, count, busy) {
        return h("div", { class: "counter" },
            h("button", {
                class: "counter__btn", type: "button",
                "aria-label": TEXTS.removeWatch, title: TEXTS.removeWatch,
                disabled: busy || count === 0,
                onClick: () => this.change(row, entry, -1),
            }, "−"),
            h("span", { class: "counter__value", "aria-live": "polite" }, String(count)),
            h("button", {
                class: "counter__btn counter__btn--add", type: "button",
                "aria-label": TEXTS.addWatch, title: TEXTS.addWatch,
                disabled: busy,
                onClick: () => this.change(row, entry, +1),
            }, "+"),
        );
    }

    /** +1 / −1 – okamžitě v řádku, při chybě zpět. Filtr se nepřepočítá, ať řádek nezmizí pod prstem. */
    /** „Seen before“ (V3.6.1) – viděno dřív, bez data. */
    async seenBefore(row, entry) {
        const tmdbId = entry.film.tmdb_id;
        this.counts.set(tmdbId, { count: 1, lastWatchedOn: null });
        this.fillRow(row, entry, true);
        try {
            await addSeenBefore([tmdbId]);
            this.watchlist.delete(tmdbId);
            toast(format("seenBeforeOne", entry.film.title));
        } catch (error) {
            this.counts.delete(tmdbId);
            toast(format("errorGeneric", error.message), "error");
        }
        this.fillRow(row, entry, false);
    }

    async change(row, entry, delta) {
        const tmdbId = entry.film.tmdb_id;
        const before = this.counts.get(tmdbId);
        const next = (before?.count ?? 0) + delta;
        if (next <= 0) {
            this.counts.delete(tmdbId);
        } else {
            this.counts.set(tmdbId, { count: next, lastWatchedOn: delta > 0 ? todayLocal() : before?.lastWatchedOn });
        }
        this.fillRow(row, entry, true);

        try {
            if (delta > 0) {
                await addWatch(tmdbId);
                this.watchlist.delete(tmdbId);       // viděný film opustí watchlist (trigger v databázi)
            } else {
                await removeLatestWatch(tmdbId);
                const exact = (await fetchMyFilmCounts(true)).get(tmdbId);
                if (exact) this.counts.set(tmdbId, exact); else this.counts.delete(tmdbId);
            }
        } catch (error) {
            if (before) this.counts.set(tmdbId, before); else this.counts.delete(tmdbId);
            toast(format("errorGeneric", error.message), "error");
        }
        this.fillRow(row, entry, false);
    }
}

