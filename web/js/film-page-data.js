// Stránka filmu (V4.5) – čistá logika bez vykreslování a bez databáze: číslo filmu z adresy,
// žánry a země v jazyce aplikace, skupiny štábu, kolekce osob a data zhlédnutí.
// Obrazovka je ve views/film.js, údaje plní Edge Function tmdb (akce film-details).

import { LOCALE, TEXTS } from "./texts.js";
import { normalize } from "./search.js";

const MAX_ID = 2_147_483_647;       // integer v databázi

/** Žánry filmů na TMDB; názvy jsou v textech jako genre_<číslo>. */
export const GENRE_IDS = [28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53, 10752, 37];

/** Číslo filmu z adresy #/film/603, nebo null. */
export function parseFilmId(text) {
    if (!/^\d{1,10}$/.test(text ?? "")) return null;
    const id = Number(text);
    return id > 0 && id <= MAX_ID ? id : null;
}

/**
 * Mají se údaje (herci, žánry…) dotáhnout? Ano, když chybí nebo jsou staré: vydaný film
 * 180 dní, chystaný nebo bez data 30. Stejné pravidlo má Edge Function tmdb.
 */
export function needsDetailsLookup(details, film, now = Date.now()) {
    if (!details?.fetched_at) return true;
    const released = film?.release_date && Date.parse(film.release_date) <= now;
    return now - Date.parse(details.fetched_at) > (released ? 180 : 30) * 86_400_000;
}

/** Názvy žánrů v jazyce aplikace. */
export function genreNames(ids) {
    return (ids ?? []).map((id) => TEXTS[`genre_${id}`]).filter(Boolean);
}

/**
 * Názvy zemí v jazyce aplikace – překládá je prohlížeč. Zaniklé země mají vlastní texty:
 * prohlížeč by Sovětský svaz ukázal jako Rusko a Československo (na TMDB „XC“) vůbec nezná.
 */
export function countryNames(codes) {
    const names = new Intl.DisplayNames(LOCALE, { type: "region", fallback: "none" });
    return (codes ?? []).map((code) => {
        if (!/^[A-Z]{2}$/.test(code ?? "")) return null;
        return TEXTS[`country_${code}`] ?? names.of(code) ?? null;
    }).filter(Boolean);
}

const CREW_ORDER = ["director", "writer", "music", "camera"];

/** Štáb po skupinách: [{ role, people }] v pořadí režie, scénář, hudba, kamera. */
export function crewGroups(crew) {
    return CREW_ORDER
        .map((role) => ({ role, people: (crew ?? []).filter((person) => person.role === role) }))
        .filter((group) => group.people.length > 0);
}

/**
 * Kolekce režiséra nebo herce podle jména (bez diakritiky, v angličtině), nebo null.
 * Série a cesty ne – postava „Rocky“ není kolekce osoby.
 */
export function collectionForPerson(name, universes) {
    const wanted = normalize(name);
    if (!wanted) return null;
    return universes.find((u) => u.kind !== "series" && u.kind !== "path" && normalize(u.name_en ?? u.name) === wanted) ?? null;
}

/** Zhlédnutí od nejnovějšího; „Seen before“ (bez data) až na konci. */
export function sortWatches(rows) {
    return [...rows].sort((a, b) =>
        Number(a.seen_before) - Number(b.seen_before)
        || (a.seen_before ? 0 : b.watched_on.localeCompare(a.watched_on))
        || b.id - a.id);
}

/** Chyba v datu zhlédnutí: "invalid" | "future" | null (v pořádku). today = "2026-12-24". */
export function watchDateProblem(value, today) {
    if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(value ?? "")) return "invalid";
    const date = new Date(`${value}T00:00:00Z`);
    // 31. února by se posunulo na březen
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return "invalid";
    return value > today ? "future" : null;
}
