// Automatické řazení (V4.6) – čistá logika pro admin panel, nic nevykresluje.

/** Návrhy po kolekcích: [{ universe, items }], nejvíc návrhů první, jinak podle názvu. */
export function groupSuggestions(suggestions) {
    const groups = new Map();
    for (const suggestion of suggestions) {
        if (!suggestion.universe || !suggestion.film) continue;
        const group = groups.get(suggestion.universe_id) ?? { universe: suggestion.universe, items: [] };
        group.items.push(suggestion);
        groups.set(suggestion.universe_id, group);
    }
    return [...groups.values()].sort((a, b) => b.items.length - a.items.length || a.universe.name.localeCompare(b.universe.name));
}

/**
 * Zdroj nové kolekce ze stavitele: vybraná osoba nebo studio, když odpovídá typu kolekce.
 * Dvojice ani klíčové slovo zdroj nemají (film jen jednoho z dvojice by do kolekce nepatřil).
 */
export function builderSource({ source, kind, role, picked }) {
    if (!picked) return null;
    if (source === "studio" && kind === "studio") return { role: "studio", tmdb_id: picked.id };
    if (source !== "person") return null;
    if (kind === "director" && role === "directing") return { role: "director", tmdb_id: picked.id };
    if (kind === "actor" && role === "acting") return { role: "actor", tmdb_id: picked.id };
    return null;
}
