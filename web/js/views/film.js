// Obrazovka: stránka filmu #/film/<číslo TMDB> (V4.5).
//
// Nahoře záběr, plakát a základní údaje; pod nimi Můj film (zhlédnutí s daty, hodnocení),
// popis, herci, štáb a kolekce. Vlastní údaje a film se načtou hned, zbytek se doplní, až dorazí –
// herce a štáb, které ještě nikdo neotevřel, stáhne z TMDB Edge Function tmdb (akce film-details).
// Výběr a řazení údajů je v ../film-page-data.js.

import {
    fetchFilm, fetchFilmDetails, fetchFilmTranslation, fetchFilmMemberships, fetchFilmWatches, fetchUniverseRows,
    fetchWatchlistIds, addWatch, addSeenBefore, updateWatchDate, deleteWatch, isUpcoming,
    lookupFilmDetails, lookupTrailer, todayLocal,
} from "../data.js";
import { isSignedIn } from "../auth.js";
import { fetchFavorites } from "../favorites.js";
import { fetchMyRating, saveRating, clearRating, fetchRatingStats, starsText } from "../ratings.js";
import { needsTrailerLookup, pickOverview, tmdbUrl, youtubeSearchUrl, youtubeUrl } from "../film-detail-data.js";
import {
    collectionForPerson, countryNames, crewGroups, genreNames, needsDetailsLookup, parseFilmId, sortWatches, watchDateProblem,
} from "../film-page-data.js";
import { TMDB_IMAGE_ROOT } from "../config.js";
import { goBack } from "../router.js";
import { setAccent } from "../theme.js";
import { TEXTS, format, number } from "../texts.js";
import { h, mount, poster, pill, backdropUrl, yearOf, formatDate, toast, loadingView, errorView } from "../dom.js";
import { ratingEditor, focusRatingEditor } from "./rating.js";
import { collectionPill, favoriteButton, watchlistStar } from "./film-controls.js";
import { soonPill } from "./coming-soon.js";
import { notFoundView } from "./not-found.js";

const CAST_PREVIEW = 8;         // kolik herců ukázat, než se klikne na „Zobrazit vše“
const DATE_PROBLEMS = { invalid: "filmPageDateInvalid", future: "filmPageDateFuture" };

export async function filmView(container, context) {
    const { params, isCurrent } = context;
    const tmdbId = parseFilmId(params.id);
    if (!tmdbId) return notFoundView(container);

    mount(container, loadingView());
    setAccent(null);
    const signedIn = isSignedIn();
    let film, memberships, watches, watchlist, rating, favorites;
    try {
        [film, memberships, watches, watchlist, rating, favorites] = await Promise.all([
            fetchFilm(tmdbId),
            fetchFilmMemberships(tmdbId),
            signedIn ? fetchFilmWatches(tmdbId) : [],
            fetchWatchlistIds(signedIn),
            signedIn ? fetchMyRating(tmdbId).catch(() => null) : null,      // hodnocení nesmí shodit stránku
            fetchFavorites(signedIn),
        ]);
    } catch (error) {
        if (!isCurrent()) return;
        mount(container, errorView(format("errorGeneric", error.message), () => filmView(container, context)));
        return;
    }
    if (!isCurrent()) return;
    if (!film) {
        renderMissing(container, tmdbId, signedIn);
        return;
    }
    document.title = `${film.title} · ${TEXTS.appName}`;
    const page = new FilmPage(container, { film, memberships, watches, watchlist, rating, favorites, signedIn });
    page.render();
    page.loadRest(isCurrent);
}

const backButton = () => h("button", { class: "back-link", type: "button", onClick: goBack }, TEXTS.filmPageBack);

/** Film, který v katalogu není – odkaz na požadavky. */
function renderMissing(container, tmdbId, signedIn) {
    document.title = `${TEXTS.filmPageMissingTitle} · ${TEXTS.appName}`;
    mount(container,
        backButton(),
        h("div", { class: "state" },
            h("h1", {}, TEXTS.filmPageMissingTitle),
            h("p", { class: "muted" }, TEXTS.filmPageMissingText),
            h("div", { class: "film-page__actions" },
                h("a", { class: "btn btn--primary", href: signedIn ? "#/requests" : "#/login" },
                    signedIn ? TEXTS.searchRequestLink : TEXTS.searchRequestSignIn),
                h("a", { class: "btn", href: tmdbUrl(tmdbId), target: "_blank", rel: "noopener" }, "TMDB ↗"))));
}

/** Stránka drží data filmu; každá část má vlastní místo a překresluje se sama. */
class FilmPage {
    constructor(container, { film, memberships, watches, watchlist, rating, favorites, signedIn }) {
        this.container = container;
        this.film = film;
        this.memberships = memberships;
        this.watches = sortWatches(watches);
        this.watchlist = watchlist;
        this.favorites = favorites;         // { films, collections }, nebo null
        this.rating = rating;               // vlastní hodnocení 1–10, nebo null
        this.signedIn = signedIn;
        this.upcoming = isUpcoming({ film, is_upcoming: memberships.some((m) => m.is_upcoming) });
        this.average = null;                // { average, votes } všech uživatelů
        this.details = null;                // řádek film_details
        this.overview = undefined;          // undefined = ještě se načítá
        this.universes = [];
        this.editing = null;                // číslo upravovaného zhlédnutí, "new", nebo null
        this.ratingOpen = false;
        this.allActors = false;
        this.busy = false;
        this.slots = Object.fromEntries(["facts", "actions", "mine", "story", "cast", "crew", "collections"]
            .map((name) => [name, h("div", { class: `film-page__${name}` })]));
    }

    render() {
        const { film, slots } = this;
        const image = backdropUrl(film.backdrop_path);
        const hero = h("section", { class: "banner film-hero" },
            backButton(),
            h("div", { class: "film-hero__main" },
                poster(film.poster_path, film.title, "film-hero__poster", true, "large"),
                h("div", { class: "film-hero__info" },
                    h("h1", { class: "film-hero__title" }, film.title),
                    film.original_title && film.original_title !== film.title
                        ? h("p", { class: "film-hero__original" }, film.original_title) : null,
                    slots.facts,
                    slots.actions)));
        if (image) hero.style.setProperty("--banner-image", `url("${image}")`);

        mount(this.container, hero,
            h("div", { class: "film-page" },
                slots.mine, slots.story, slots.cast, slots.crew, slots.collections,
                h("p", { class: "film-page__source muted" },
                    TEXTS.filmPageSource, " ",
                    h("a", { href: tmdbUrl(film.tmdb_id), target: "_blank", rel: "noopener" }, "TMDB ↗"))));
        this.renderFacts();
        this.renderActions();
        this.renderMine();
        this.renderStory();
    }

    /** Popis, herci, kolekce, průměr a trailer – každé se doplní, až dorazí. Chyba = část se neukáže. */
    loadRest(isCurrent) {
        const { film } = this;
        const id = film.tmdb_id;
        const show = (promise, apply) => promise.then((value) => { if (isCurrent()) apply(value); }, () => { });

        show(fetchFilmTranslation(id), (translation) => {
            this.overview = pickOverview(film, translation);
            this.renderStory();
        });
        show(fetchRatingStats([id]), (stats) => {
            this.average = stats.get(id) ?? null;
            this.renderMine();
        });
        show(fetchUniverseRows(), (universes) => {
            this.universes = universes;
            this.renderPeople();
            this.renderCollections();
        });
        show(fetchFilmDetails(id), (details) => {
            this.setDetails(details);
            if (needsDetailsLookup(details, film)) {
                show(lookupFilmDetails(id), (fresh) => { if (fresh) this.setDetails(fresh); });
            }
        });
        if (needsTrailerLookup(film)) {
            show(lookupTrailer(id), (key) => {
                if (!key) return;
                film.trailer_key = key;
                this.renderActions();
            });
        }
    }

    setDetails(details) {
        this.details = details;
        this.renderFacts();
        this.renderPeople();
    }

    /** Rok, délka, země, žánry a režie pod názvem. */
    renderFacts() {
        const { film, details } = this;
        const director = crewGroups(details?.crew).find((group) => group.role === "director");
        const line = [
            this.upcoming ? null : yearOf(film.release_date),
            film.runtime ? format("minutes", film.runtime) : null,
            ...countryNames(details?.countries),
        ].filter(Boolean).join(" · ");
        mount(this.slots.facts,
            line ? h("p", { class: "film-hero__line" }, line) : null,
            director
                ? h("p", { class: "film-hero__line" }, `${TEXTS.crew_director}: `, this.renderNames(director.people)) : null,
            h("div", { class: "pills" },
                this.upcoming ? soonPill(film) : null,
                genreNames(details?.genres).map((name) => pill(name))));
    }

    renderActions() {
        const { film } = this;
        const trailer = youtubeUrl(film.trailer_key);
        mount(this.slots.actions,
            h("a", {
                class: "btn btn--primary btn--small", href: trailer ?? youtubeSearchUrl(film), target: "_blank", rel: "noopener",
            }, `▶ ${trailer ? TEXTS.filmDetailTrailer : TEXTS.filmDetailFindTrailer}`),
            this.favorites ? favoriteButton("film", film.tmdb_id, film.title, this.favorites.films) : null,
            this.signedIn ? watchlistStar(film, this.watchlist, "", { labelled: true }) : null,
            this.signedIn
                ? h("button", {
                    class: "btn btn--small", type: "button",
                    onClick: async () => (await import("./list-picker.js")).openListPicker(film),
                }, `☰ ${TEXTS.listAddTo}`)
                : null);
    }

    // ------------------------------------------------------------------
    // Můj film
    // ------------------------------------------------------------------

    renderMine() {
        const average = this.average
            ? h("span", { class: "pill pill--rating", title: format("ratingAverageTitle", this.average.average, this.average.votes) },
                `MMD ★ ${number(this.average.average, 1)}`, h("span", { class: "pill__sub" }, `· ${this.average.votes}`))
            : null;
        // Chystaný film ještě nikdo vidět nemohl – zbývá watchlist nahoře
        if (this.upcoming && this.watches.length === 0) {
            mount(this.slots.mine);
            return;
        }
        if (!this.signedIn) {
            mount(this.slots.mine, h("section", { class: "film-mine" },
                h("div", { class: "film-mine__head" }, h("h2", {}, TEXTS.filmPageMine), average),
                h("p", { class: "muted" }, TEXTS.filmPageSignIn),
                h("a", { class: "btn btn--small", href: "#/login" }, TEXTS.navSignIn)));
            return;
        }
        const count = this.watches.length;
        mount(this.slots.mine, h("section", { class: "film-mine" },
            h("div", { class: "film-mine__head" },
                h("h2", {}, TEXTS.filmPageMine),
                h("span", { class: `pill${count > 0 ? " pill--accent" : ""}` }, count > 0 ? format("watchedTimes", count) : TEXTS.notWatched),
                average),
            h("div", { class: "film-page__actions" },
                h("button", {
                    class: "btn btn--primary btn--small", type: "button", disabled: this.busy,
                    onClick: () => this.change(() => addWatch(this.film.tmdb_id), TEXTS.filmPageAdded),
                }, TEXTS.filmPageAddToday),
                h("button", {
                    class: "btn btn--small", type: "button", disabled: this.busy, "aria-expanded": String(this.editing === "new"),
                    onClick: () => this.edit(this.editing === "new" ? null : "new"),
                }, TEXTS.filmPageAddDate),
                count === 0
                    ? h("button", {
                        class: "link-button film__seen", type: "button", disabled: this.busy, title: TEXTS.seenBeforeHint,
                        onClick: () => this.change(() => addSeenBefore([this.film.tmdb_id]), format("seenBeforeOne", this.film.title)),
                    }, TEXTS.seenBeforeAsk)
                    : null),
            this.editing === "new"
                ? this.renderDateForm(todayLocal(), (date) => this.change(() => addWatch(this.film.tmdb_id, date), TEXTS.filmPageAdded))
                : null,
            count > 0 ? h("ul", { class: "film-watches" }, this.watches.map((watch) => this.renderWatch(watch))) : null,
            count > 0 || this.rating ? this.renderRating() : null));
    }

    renderWatch(watch) {
        const date = watch.seen_before ? TEXTS.seenBeforeStatus : formatDate(watch.watched_on);
        if (this.editing === watch.id) {
            return h("li", { class: "film-watch" }, this.renderDateForm(watch.seen_before ? todayLocal() : watch.watched_on,
                (value) => this.change(() => updateWatchDate(watch.id, value), TEXTS.filmPageDateSaved)));
        }
        const change = watch.seen_before ? TEXTS.filmPageSetDate : TEXTS.filmPageChangeDate;
        return h("li", { class: "film-watch" },
            h("span", { class: "film-watch__date" }, date),
            h("button", {
                class: "link-button", type: "button", disabled: this.busy, "aria-label": `${change}: ${date}`,
                onClick: () => this.edit(watch.id),
            }, change),
            h("button", {
                class: "link-button film-watch__delete", type: "button", disabled: this.busy, "aria-label": `${TEXTS.filmPageDelete}: ${date}`,
                onClick: () => {
                    if (!window.confirm(`${TEXTS.filmPageDeleteConfirm}\n${date}`)) return;
                    this.change(() => deleteWatch(watch.id), TEXTS.filmPageDeleted);
                },
            }, TEXTS.filmPageDelete));
    }

    /** Výběr data (nové zhlédnutí i oprava). onSave(datum) se volá jen s platným datem. */
    renderDateForm(value, onSave) {
        const today = todayLocal();
        const input = h("input", { type: "date", value, max: today, required: true, "aria-label": TEXTS.filmPageDate });
        const error = h("p", { class: "form-error", role: "alert" });
        return h("form", {
            class: "film-date", novalidate: true,
            onSubmit: (event) => {
                event.preventDefault();
                const problem = watchDateProblem(input.value, today);
                error.textContent = problem ? TEXTS[DATE_PROBLEMS[problem]] : "";
                if (!problem) onSave(input.value);
            },
            onKeydown: (event) => { if (event.key === "Escape") this.edit(null); },
        },
            input,
            h("button", { class: "btn btn--primary btn--small", type: "submit", disabled: this.busy }, TEXTS.filmPageSave),
            h("button", { class: "btn btn--small", type: "button", onClick: () => this.edit(null) }, TEXTS.cancel),
            error);
    }

    edit(target) {
        this.editing = target;
        this.renderMine();
        this.slots.mine.querySelector('input[type="date"]')?.focus();
    }

    /** Zápis zhlédnutí: uloží, znovu načte seznam a překreslí. Při chybě zůstane rozepsaný formulář. */
    async change(save, message) {
        if (this.busy) return;
        this.busy = true;
        this.slots.mine.querySelectorAll("button").forEach((button) => { button.disabled = true; });
        try {
            await save();
            this.editing = null;
            toast(message);
            this.watches = sortWatches(await fetchFilmWatches(this.film.tmdb_id));
            // Viděný film databáze z watchlistu sama odebere
            this.watchlist = await fetchWatchlistIds(true);
            this.renderActions();
        } catch (error) {
            toast(format("errorGeneric", error.message), "error");
        }
        this.busy = false;
        this.renderMine();
    }

    renderRating() {
        const mine = this.rating;
        const toggle = (open) => {
            this.ratingOpen = open;
            this.renderMine();
            if (open) focusRatingEditor(this.slots.mine.querySelector(".rate-editor"));
            else this.slots.mine.querySelector(".rate-btn")?.focus();
        };
        return h("div", { class: "film-mine__rating" },
            h("span", {}, TEXTS.filmPageMyRating),
            h("button", {
                class: `rate-btn${mine ? " rate-btn--set" : ""}`, type: "button", "aria-expanded": String(this.ratingOpen),
                title: mine ? format("rateYours", starsText(mine)) : TEXTS.rateAction,
                onClick: () => toggle(!this.ratingOpen),
            }, mine ? `★ ${starsText(mine)}` : `☆ ${TEXTS.rateAction}`),
            this.ratingOpen
                ? ratingEditor({ title: this.film.title, score: mine, onChange: (score) => this.rate(score), onClose: () => toggle(false) })
                : null);
    }

    /** Hodnocení se ukáže hned, při chybě se vrátí původní; pak se obnoví průměr. */
    async rate(score) {
        const id = this.film.tmdb_id;
        const before = this.rating;
        this.rating = score;
        this.ratingOpen = false;
        this.renderMine();
        try {
            if (score) await saveRating(id, score); else await clearRating(id);
            toast(score ? format("ratingSaved", starsText(score)) : TEXTS.ratingCleared);
        } catch (error) {
            this.rating = before;
            this.renderMine();
            toast(format("errorGeneric", error.message), "error");
            return;
        }
        this.average = (await fetchRatingStats([id]).catch(() => null))?.get(id) ?? null;
        this.renderMine();
    }

    // ------------------------------------------------------------------
    // Popis, herci, štáb, kolekce
    // ------------------------------------------------------------------

    renderStory() {
        const { overview } = this;
        mount(this.slots.story, h("h2", {}, TEXTS.filmPageStory),
            h("p", { class: overview ? "film-page__overview" : "muted" },
                overview === undefined ? TEXTS.loading : overview ?? TEXTS.filmDetailNoOverview));
    }

    renderPeople() {
        this.renderFacts();
        this.renderCast();
        const groups = crewGroups(this.details?.crew);
        mount(this.slots.crew, groups.length === 0 ? null : [
            h("h2", {}, TEXTS.filmPageCrew),
            h("dl", { class: "film-crew" }, groups.map((group) => h("div", {},
                h("dt", {}, TEXTS[`crew_${group.role}`]),
                h("dd", {}, this.renderNames(group.people))))),
        ]);
    }

    renderCast() {
        const actors = this.details?.actors ?? [];
        const shown = this.allActors ? actors : actors.slice(0, CAST_PREVIEW);
        mount(this.slots.cast, actors.length === 0 ? null : [
            h("h2", {}, TEXTS.filmPageCast),
            h("ul", { class: "film-cast" }, shown.map((actor) => h("li", { class: "film-actor" },
                actor.photo
                    ? h("img", { class: "film-actor__photo", src: `${TMDB_IMAGE_ROOT}w185${actor.photo}`, alt: "", loading: "lazy", decoding: "async" })
                    : h("span", { class: "film-actor__photo film-actor__photo--empty", "aria-hidden": "true" }, actor.name.slice(0, 1)),
                h("span", { class: "film-actor__name" }, this.renderNames([actor])),
                actor.character ? h("span", { class: "film-actor__role muted" }, actor.character) : null))),
            actors.length > CAST_PREVIEW
                ? h("button", {
                    class: "btn btn--small", type: "button", "aria-expanded": String(this.allActors),
                    onClick: () => {
                        this.allActors = !this.allActors;
                        this.renderCast();
                        this.slots.cast.querySelector("button")?.focus({ preventScroll: true });
                    },
                }, this.allActors ? TEXTS.filmPageShowLess : format("filmPageShowAll", actors.length))
                : null,
        ]);
    }

    /** Jména oddělená čárkou; kdo má v MMD kolekci, je odkaz na ni. */
    renderNames(people) {
        return people.flatMap((person, index) => {
            const collection = collectionForPerson(person.name, this.universes);
            return [
                index > 0 ? ", " : null,
                collection ? h("a", { href: `#/collection/${collection.slug}` }, person.name) : person.name,
            ];
        });
    }

    renderCollections() {
        const ids = new Set(this.memberships.map((m) => m.universe_id));
        const collections = this.universes.filter((u) => ids.has(u.id));
        mount(this.slots.collections, collections.length === 0 ? null : [
            h("h2", {}, TEXTS.filmDetailCollections),
            h("div", { class: "pills" }, collections.map((u) => collectionPill(u))),
        ]);
    }
}
