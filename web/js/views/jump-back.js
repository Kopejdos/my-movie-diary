// Řada „Naskoč zpět“ (V4.8) pod „Co dneska?“ – nejvýš tři filmy, které uživatel viděl už dávno.
// Výběr a bodování je v ../jump-back.js; tady je vykreslení a tlačítka. Bez filmů se řada neukáže.

import { addWatch, todayLocal } from "../data.js";
import { hideFromJumpBack } from "../favorites.js";
import { hiddenUntil, pickJumpBack, yearsSince } from "../jump-back.js";
import { buildCatalog } from "../today.js";
import { TEXTS, LOCALE, format } from "../texts.js";
import { h, mount, poster, pill, yearOf, toast } from "../dom.js";
import { heartIcon } from "./film-controls.js";

let relativeTime;       // vytvoří se až při použití – na telefonu to trvá i desetiny vteřiny (V4.11)
const yearsAgo = (years) => (relativeTime ??= new Intl.RelativeTimeFormat(LOCALE)).format(-years, "year");

/**
 * data = { universes, items, otherFilms, counts, favorites, hidden, userId };
 * onWatched = po označení filmu jako viděného (přehled se načte znovu).
 */
export function jumpBackRow(data, onWatched) {
    const today = todayLocal();
    const catalog = buildCatalog(data.universes, data.items, today, data.otherFilms);
    const grid = h("div", { class: "today__grid" });
    const section = h("section", { class: "jump-back", "aria-labelledby": "jump-back-title" },
        h("div", { class: "section-title" },
            h("h2", { id: "jump-back-title" }, TEXTS.jumpBackTitle),
            h("span", { class: "muted jump-back__intro" }, TEXTS.jumpBackIntro)),
        grid);

    function render() {
        const picks = pickJumpBack({
            catalog, counts: data.counts, favorites: data.favorites, hidden: data.hidden,
            today, seed: `${today}|${data.userId ?? ""}`,           // stejný den = stejné filmy
        });
        section.hidden = picks.length === 0;
        mount(grid, picks.map(card));
    }

    function card({ film, lastWatchedOn, favorite }) {
        const href = `#/film/${film.tmdb_id}`;
        const years = yearsSince(lastWatchedOn, today);
        return h("article", { class: "today-card" },
            h("a", { class: "today-card__poster-link", href, tabindex: "-1", "aria-hidden": "true" },
                poster(film.poster_path, film.title, "today-card__poster", false, "small")),
            h("div", { class: "today-card__body" },
                h("h3", { class: "today-card__title" }, h("a", { href }, film.title)),
                h("p", { class: "today-card__reason" },
                    favorite ? [heartIcon(), " "] : null,
                    years === null ? TEXTS.seenBeforeStatus : format("jumpBackLast", yearsAgo(years))),
                h("div", { class: "pills" },
                    pill(yearOf(film.release_date)),
                    film.runtime ? pill(format("minutes", film.runtime)) : null),
                h("div", { class: "today-card__actions" }, watchedButton(film), laterButton(film))));
    }

    function watchedButton(film) {
        const button = h("button", {
            class: "btn btn--small btn--today", type: "button", "aria-label": `${TEXTS.markWatched}: ${film.title}`,
            onClick: async () => {
                button.disabled = true;
                try {
                    await addWatch(film.tmdb_id);
                    toast(format("todayMarked", film.title));
                    onWatched();
                } catch (error) {
                    toast(format("errorGeneric", error.message), "error");
                    button.disabled = false;
                }
            },
        }, `+ ${TEXTS.markWatchedShort}`);
        return button;
    }

    /** „Teď ne“: film zmizí hned, uložení běží na pozadí; při chybě se vrátí. */
    function laterButton(film) {
        return h("button", {
            class: "btn btn--small jump-back__later", type: "button", title: TEXTS.jumpBackLaterTitle,
            "aria-label": `${TEXTS.jumpBackLater}: ${film.title}`,
            onClick: async () => {
                data.hidden.add(film.tmdb_id);
                render();
                grid.querySelector(".jump-back__later")?.focus();       // klávesnice zůstane v řadě
                try {
                    await hideFromJumpBack(film.tmdb_id, hiddenUntil(today));
                    toast(format("jumpBackHidden", film.title));
                } catch (error) {
                    data.hidden.delete(film.tmdb_id);
                    render();
                    toast(format("errorGeneric", error.message), "error");
                }
            },
        }, TEXTS.jumpBackLater);
    }

    render();
    return section;
}
