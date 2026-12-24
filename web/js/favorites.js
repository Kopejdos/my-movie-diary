// Oblíbené filmy a kolekce (V4.8) – data. Vykreslení: views/favorites.js, srdíčka views/film-controls.js.
// Vlastní oblíbené se čtou přímo z tabulek; cizí (veřejný profil, přítel) jen přes funkci user_favorites.
// K účtu se ukládá i „Teď ne“ v řadě Naskoč zpět (jump-back.js).

import { supabase } from "./supabase.js";
import { check, fetchAllRows } from "./db.js";
import { catalogReady, localizeRows } from "./catalog-i18n.js";

/** Tabulka a sloupec podle toho, co se přidává do oblíbených. */
const TARGETS = {
    film: { table: "film_favorites", column: "tmdb_id" },
    collection: { table: "collection_favorites", column: "universe_id" },
};

async function fetchIds({ table, column }) {
    const rows = await fetchAllRows(() => supabase.from(table).select(column).order(column));
    return new Set(rows.map((row) => row[column]));
}

/**
 * Vlastní oblíbené { films, collections } (množiny čísel). null = nepřihlášený nebo chyba
 * (třeba databáze bez migrace V4.8) – srdíčka se pak neukážou a zbytek stránky funguje dál.
 */
export async function fetchFavorites(signedIn) {
    if (!signedIn) return null;
    try {
        const [films, collections] = await Promise.all([fetchIds(TARGETS.film), fetchIds(TARGETS.collection)]);
        return { films, collections };
    } catch {
        return null;
    }
}

/** Přidá film / kolekci do oblíbených, nebo odebere. type = "film" | "collection". */
export async function setFavorite(type, id, on) {
    const { table, column } = TARGETS[type];
    const query = supabase.from(table);
    // Už přidané (jiné okno) není chyba
    await (on
        ? query.upsert({ [column]: id }, { onConflict: `user_id,${column}`, ignoreDuplicates: true })
        : query.delete().eq(column, id)).then(check);
}

/**
 * Oblíbené uživatele podle nicku: { films: [{ tmdb_id, film }], collections: [id] }, naposledy přidané první.
 * null = profil neexistuje, nebo je soukromý.
 */
export async function fetchUserFavorites(username) {
    const [favorites] = await Promise.all([
        supabase.rpc("user_favorites", { p_username: username }).then(check),
        catalogReady,
    ]);
    if (favorites) localizeRows(favorites.films);
    return favorites;
}

/** Filmy odložené přes „Teď ne“, kterým lhůta ještě neskončila (množina čísel). */
export async function fetchHiddenJumpBack(today) {
    const rows = await fetchAllRows(() => supabase
        .from("jump_back_hidden").select("tmdb_id").gt("hidden_until", today).order("tmdb_id"));
    return new Set(rows.map((row) => row.tmdb_id));
}

/** „Teď ne“ – film se do daného dne v řadě Naskoč zpět neukáže. */
export async function hideFromJumpBack(tmdbId, until) {
    await supabase.from("jump_back_hidden")
        .upsert({ tmdb_id: tmdbId, hidden_until: until }, { onConflict: "user_id,tmdb_id" }).then(check);
}
