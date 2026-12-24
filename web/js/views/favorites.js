// Oblíbené (V4.8): vlastní stránka #/favorites (záložka ♥ v profilu) a stejný obsah
// na veřejném profilu a u přítele. Data jsou v ../favorites.js.

import { fetchUserFavorites } from "../favorites.js";
import { fetchUniverses } from "../data.js";
import { getProfile, hasGeneratedUsername, isSignedIn } from "../auth.js";
import { navigate } from "../router.js";
import { setAccent } from "../theme.js";
import { TEXTS, collections, format, movies } from "../texts.js";
import { h, mount, yearOf, loadingView, errorView } from "../dom.js";
import { filmGrid } from "./film-controls.js";
import { profileTabs } from "./stats.js";
import { universeCard } from "./universes.js";

export async function favoritesView(container) {
    setAccent(null);
    if (!isSignedIn()) {
        navigate("/login");
        return;
    }
    // Uživatel z Googlu si nejdřív vybere nick (v nastavení)
    if (hasGeneratedUsername()) {
        navigate("/settings");
        return;
    }
    document.title = `${TEXTS.favoritesTitle} · ${TEXTS.appName}`;
    mount(container, profileTabs("favorites"), favoritesSection(getProfile().username, true));
}

/** Oblíbené kolekce a filmy uživatele – načtou se samy. Postup v kolekcích jen u vlastních. */
export function favoritesSection(username, isOwn) {
    const section = h("section", { class: "favorites" });
    const load = () => {
        mount(section, loadingView());
        Promise.all([fetchUserFavorites(username), fetchUniverses()]).then(([favorites, universes]) => {
            const byId = new Map(universes.map((universe) => [universe.id, universe]));
            const mine = (favorites?.collections ?? []).map((id) => byId.get(id)).filter(Boolean);
            const films = favorites?.films ?? [];
            if (mine.length === 0 && films.length === 0) {
                mount(section, h("div", { class: "empty-filter" }, isOwn ? TEXTS.favoritesEmpty : TEXTS.favoritesEmptyOther));
                return;
            }
            mount(section,
                mine.length > 0
                    ? [heading(TEXTS.favoritesCollections, collections(mine.length)),
                        h("div", { class: "universe-grid" }, mine.map((universe) => universeCard(universe, isOwn)))]
                    : null,
                films.length > 0
                    ? [heading(TEXTS.favoritesFilms, movies(films.length)),
                        filmGrid(films.map((row) => ({
                            film: { tmdb_id: row.tmdb_id, ...row.film }, note: yearOf(row.film.release_date),
                        })))]
                    : null);
        }).catch((error) => mount(section, errorView(format("errorGeneric", error.message), load)));
    };
    load();
    return section;
}

function heading(title, count) {
    return h("div", { class: "section-title" }, h("h2", {}, title), h("span", { class: "muted" }, count));
}
