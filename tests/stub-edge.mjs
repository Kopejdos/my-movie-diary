// Náhrada supabase-js pro test Edge Functions: tabulky v paměti, jen to, co testované akce volají
// (select → eq → maybeSingle, upsert, update → eq).
export const tables = {};
export const writes = [];

function query(name) {
    const filters = [];
    const matches = (row) => filters.every(([column, value]) => row[column] === value);
    return {
        select() { return this; },
        eq(column, value) { filters.push([column, value]); return this; },
        maybeSingle() {
            if (!tables[name]) return Promise.resolve({ data: null, error: { message: `relation ${name} does not exist` } });
            return Promise.resolve({ data: tables[name].find(matches) ?? null, error: null });
        },
        upsert(row) {
            writes.push([name, row]);
            tables[name] = [...tables[name].filter((old) => old.tmdb_id !== row.tmdb_id), row];
            return Promise.resolve({ error: null });
        },
    };
}

export const createClient = () => ({ from: query });
export class SupabaseClient {}      // ve funkci jen jako typ
