// Sdílené ovládací prvky u filmů (V3.6.2) – dřív byly zkopírované v několika pohledech.
//   watchlistStar  – hvězdička ☆ / ★ pro watchlist (kolekce, hledání, Coming soon, Upcoming)
//   filmLink       – plakát / název jako odkaz na stránku filmu (hledání, statistiky, porovnání)
//   collectionPill – barevná pilulka s odkazem na kolekci (hledání, watchlist, Today, requesty…)

import { addToWatchlist, removeFromWatchlist } from "../data.js";
import { TEXTS, format } from "../texts.js";
import { h, toast } from "../dom.js";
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
