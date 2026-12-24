// Sdílené ovládací prvky u filmů (V3.6.2) – dřív byly zkopírované v několika pohledech.
//   watchlistStar  – hvězdička ☆ / ★ pro watchlist (kolekce, hledání, Coming soon, Upcoming)
//   favoriteButton – ♡ / ♥ oblíbený film nebo kolekce (stránka filmu, detail, kolekce – V4.8)
//   heartMark      – malé ♥ u názvu oblíbeného filmu v řádku kolekce
//   filmGrid       – mřížka malých plakátů (porovnání, oblíbené)
//   filmLink       – plakát / název jako odkaz na stránku filmu (hledání, statistiky, porovnání)
//   collectionPill – barevná pilulka s odkazem na kolekci (hledání, watchlist, Today, requesty…)

import { addToWatchlist, removeFromWatchlist } from "../data.js";
import { setFavorite } from "../favorites.js";
import { TEXTS, format } from "../texts.js";
import { h, poster, toast } from "../dom.js";
import { inkFor } from "../theme.js";

/**
 * Hvězdička watchlistu. Překresluje jen sama sebe – změnu zapíše optimisticky
 * do sdílené množiny `watchlist` (Set tmdb_id), a když uložení selže, vrátí ji zpět.
 * @param {{ tmdb_id: number, title: string }} film
 * @param {Set<number>} watchlist
 * @param {string} [extraClass] další CSS třída (např. "soon-card__star")
 * @param {{ labelled?: boolean }} [options] labelled = tlačítko s textem (stránka filmu, V4.5)
 */
export function watchlistStar(film, watchlist, extraClass = "", { labelled = false } = {}) {
    const id = film.tmdb_id;
    const base = `${labelled ? "btn btn--small star-label" : "star-btn"} ${extraClass}`.trim();
    const active = labelled ? "star-label--active" : "star-btn--active";
    const button = h("button", { class: base, type: "button" });

    const paint = () => {
        const inList = watchlist.has(id);
        const label = inList ? TEXTS.watchlistRemove : TEXTS.watchlistAdd;
        button.className = inList ? `${base} ${active}` : base;
        button.textContent = `${inList ? "★" : "☆"}${labelled ? ` ${TEXTS.navWatchlist}` : ""}`;
        button.title = label;
        button.setAttribute("aria-label", `${label}: ${film.title}`);
        button.setAttribute("aria-pressed", String(inList));
    };

    button.addEventListener("click", async () => {
        const inList = watchlist.has(id);
        if (inList) watchlist.delete(id); else watchlist.add(id);
        paint();
        try {
            if (inList) await removeFromWatchlist(id); else await addToWatchlist(id);
            toast(inList ? TEXTS.watchlistRemoved : TEXTS.watchlistAdded);
        } catch (error) {
            if (inList) watchlist.add(id); else watchlist.delete(id);
            paint();
            toast(format("errorGeneric", error.message), "error");
        }
    });

    paint();
    return button;
}

/** Srdíčko (jen ozdoba, význam nese text vedle něj). \uFE0E = znak v barvě textu, ne emoji. */
export function heartIcon(full = true) {
    return h("span", { class: `heart${full ? " heart--full" : ""}`, "aria-hidden": "true" }, full ? "♥\uFE0E" : "♡");
}

/**
 * Tlačítko ♡ / ♥ Favorite. Změnu zapíše hned do sdílené množiny `favorites` a překreslí sebe
 * i srdíčka u názvu téhož filmu na stránce; když uložení selže, vrátí ji zpět.
 * @param {"film" | "collection"} type
 * @param {number} id číslo filmu (TMDB) nebo kolekce
 * @param {Set<number>} favorites
 */
export function favoriteButton(type, id, name, favorites) {
    const button = h("button", { type: "button" });
    const paint = () => {
        const on = favorites.has(id);
        const label = on ? TEXTS.favoriteRemove : TEXTS.favoriteAdd;
        button.className = `btn btn--small favorite-btn${on ? " favorite-btn--on" : ""}`;
        button.replaceChildren(heartIcon(on), ` ${TEXTS.favorite}`);
        button.title = label;
        button.setAttribute("aria-label", `${label}: ${name}`);
        button.setAttribute("aria-pressed", String(on));
        if (type === "film") {
            for (const mark of document.querySelectorAll(`[data-heart-film="${id}"]`)) mark.hidden = !on;
        }
    };
    const flip = () => {
        if (!favorites.delete(id)) favorites.add(id);
        paint();
    };
    button.addEventListener("click", async () => {
        flip();
        const on = favorites.has(id);
        button.disabled = true;             // rychlé dvojí kliknutí by mohlo uložit opačný stav
        try {
            await setFavorite(type, id, on);
            toast(on ? TEXTS.favoriteAdded : TEXTS.favoriteRemoved);
        } catch (error) {
            flip();
            toast(format("errorGeneric", error.message), "error");
        }
        button.disabled = false;
    });
    paint();
    return button;
}

/** ♥ u názvu filmu v řádku. favorites = { films } nebo null (nepřihlášený). */
export function heartMark(film, favorites) {
    if (!favorites) return null;
    return h("span", {
        class: "film__heart", "data-heart-film": film.tmdb_id, hidden: !favorites.films.has(film.tmdb_id),
        role: "img", "aria-label": TEXTS.favorite,
    }, heartIcon());
}

/** Mřížka malých plakátů s názvem a poznámkou (rok, hodnocení…). */
export function filmGrid(entries) {
    return h("ul", { class: "cmp-grid" }, entries.map(({ film, note }) => h("li", { class: "cmp-film" },
        poster(film.poster_path, film.title, "cmp-film__poster", false, "small"),
        h("span", { class: "cmp-film__title" }, filmLink(film, film.title)),
        note ? h("span", { class: "cmp-film__note" }, note) : null)));
}

/** Plakát nebo název filmu jako odkaz na jeho stránku (V4.5 – hledání, statistiky, porovnání). */
export function filmLink(film, content, className = "film-open") {
    return h("a", { class: className, href: `#/film/${film.tmdb_id}`, "aria-label": film.title }, content);
}

/**
 * Barevná pilulka s odkazem na kolekci (barva kolekce + čitelný text).
 * @param {{ slug: string, name: string, color?: string }} universe
 * @param {string} [extraClass]
 */
export function collectionPill(universe, extraClass = "") {
    const link = h("a", {
        class: extraClass ? `pill pill--universe ${extraClass}` : "pill pill--universe",
        href: `#/collection/${universe.slug}`,
    }, universe.name);
    if (universe.color) {
        link.style.setProperty("--c", universe.color);
        link.style.setProperty("--c-ink", inkFor(universe.color));
    }
    return link;
}
