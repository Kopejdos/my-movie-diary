// Náhrada supabase-js pro testy Edge Functions: tabulky v paměti a jen ta část dotazů, kterou
// testované akce používají. Vnořené řádky umí jen „film:films(…)“ a „universe:universes(…)“.
export const tables = {};
export const writes = [];           // [tabulka, zapsaný řádek] v pořadí zápisů
export const rpcs = {};             // databázové funkce: název → (parametry) => data

/** Podle čeho upsert pozná stejný řádek, když to dotaz neříká (onConflict). */
const KEYS = { films: "tmdb_id", film_details: "tmdb_id", film_translations: "tmdb_id,lang" };
let nextId = 1000;

class Query {
    constructor(name) {
        this.name = name;
        this.filters = [];
        this.orders = [];
        this.action = "select";
    }

    select(columns = "*", options = {}) {
        this.columns = columns;
        this.wantCount = options.count === "exact";
        this.returning = true;
        return this;
    }
    insert(rows) { return this.write("insert", rows); }
    upsert(rows, options = {}) { this.options = options; return this.write("upsert", rows); }
    update(values) { return this.write("update", values); }
    delete() { return this.write("delete", null); }
    write(action, payload) { this.action = action; this.payload = payload; return this; }

    where(test) { this.filters.push(test); return this; }
    eq(column, value) { return this.where((row) => row[column] === value); }
    in(column, values) { return this.where((row) => values.includes(row[column])); }
    is(column, value) { return this.where((row) => (row[column] ?? null) === value); }
    gt(column, value) { return this.where((row) => row[column] > value); }
    order(column, { ascending = true } = {}) { this.orders.push([column, ascending ? 1 : -1]); return this; }
    limit(n) { this.max = n; return this; }
    range(from, to) { this.from = from; this.max = to - from + 1; return this; }
    single() { this.one = true; return this; }
    maybeSingle() { this.one = true; return this; }

    embed(row) {
        const copy = { ...row };
        if (this.columns?.includes("film:films")) copy.film = tables.films.find((f) => f.tmdb_id === row.tmdb_id) ?? null;
        if (this.columns?.includes("universe:universes")) copy.universe = tables.universes.find((u) => u.id === row.universe_id) ?? null;
        return copy;
    }

    run() {
        const table = tables[this.name];
        if (!table) return { data: null, count: null, error: { code: "PGRST205", message: `relation ${this.name} does not exist` } };
        const matches = (row) => this.filters.every((test) => test(row));
        let rows;
        if (this.action === "insert" || this.action === "upsert") {
            const key = (this.options?.onConflict ?? KEYS[this.name] ?? "id").split(",");
            const same = (a, b) => key.every((column) => a[column] === b[column]);
            rows = [];
            for (const row of [this.payload].flat()) {
                const old = this.action === "upsert" ? table.find((r) => same(r, row)) : null;
                if (old && this.options?.ignoreDuplicates) continue;
                const saved = old ? Object.assign(old, row) : { id: nextId++, ...row };
                if (!old) table.push(saved);
                writes.push([this.name, row]);
                rows.push(saved);
            }
        } else {
            rows = table.filter(matches);
            if (this.action === "update") for (const row of rows) { Object.assign(row, this.payload); writes.push([this.name, this.payload]); }
            if (this.action === "delete") tables[this.name] = table.filter((row) => !matches(row));
        }
        const count = this.wantCount ? rows.length : null;
        for (const [column, direction] of [...this.orders].reverse()) {
            rows = [...rows].sort((a, b) => (a[column] > b[column] ? direction : a[column] < b[column] ? -direction : 0));
        }
        rows = rows.slice(this.from ?? 0, this.max === undefined ? undefined : (this.from ?? 0) + this.max).map((row) => this.embed(row));
        return { data: this.one ? rows[0] ?? null : rows, count, error: null };
    }

    then(resolve, reject) { return Promise.resolve().then(() => this.run()).then(resolve, reject); }
}

export const createClient = () => ({
    from: (name) => new Query(name),
    rpc: async (name, params) => rpcs[name]
        ? { data: await rpcs[name](params), error: null }
        : { data: null, error: { code: "PGRST202", message: `function ${name} does not exist` } },
    auth: { getUser: (token) => Promise.resolve({ data: { user: token === "admin" ? { id: "admin" } : null }, error: null }) },
});
export class SupabaseClient {}      // ve funkci jen jako typ
