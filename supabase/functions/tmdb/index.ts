// =====================================================================
// My Movie Diary – Edge Function "tmdb"
//
// Akce (parametr ?action=…):
//   import  – POST, tělo = supabase/seed/universes.json
//             Dohledá filmy v TMDB, uloží je do tabulky films a vytvoří
//             univerza + jejich položky. Jen pro správce (hlavička x-admin-key).
//             Volitelně ?only=mcu – importuje jen jedno univerzum.
//             Filmy, které ještě nevyšly, se uloží s is_upcoming = true
//             (oddíl Coming soon, V3.3). Zrušené se jen vypíšou v reportu.
//             Hranici „do konce roku letos + 5“ počítá až web podle dnešního
//             data (V3.3.1) – posouvá se sama, import ji neřeší.
//             Položky změněné v aplikaci (universe_items.source = 'request'
//             / 'admin') import nemaže (V3.5.2, V3.5.2.1).
//   seed-sync – POST, tělo = text universes.json; vrátí ho doplněný o změny
//             z aplikace – požadavky i admin panel (scripts/sync-seed.sh).
//             Jen pro správce.
//   translate – POST (V4.2.2): stáhne z TMDB názvy a popisy filmů v češtině,
//             němčině, španělštině a ukrajinštině pro filmy, které ještě přeložené
//             nejsou (films.translated_at je null) – po dávkách (?limit=, výchozí 150).
//             Vrací { translated, remaining }; scripts/translate.sh ji volá, dokud
//             remaining není 0. Import překládá filmy rovnou (stejný dotaz na TMDB).
//             Jen pro správce. Od V4.4.6 si zjistí i původní jazyk filmu (films.original_language).
//   film-trailer – GET ?id=<tmdb_id> (V4.4.6, veřejná): klíč traileru na YouTube pro detail filmu.
//             Jen pro filmy, které už jsou v katalogu; výsledek se uloží (films.trailer_key),
//             TMDB se ptá jen poprvé (film bez traileru se zkusí znovu po 30 dnech).
//   film-details – GET ?id=<tmdb_id> (V4.5, veřejná): žánry, země, studia, herci a štáb pro stránku
//             filmu. Jen filmy z katalogu; uloží se do tabulky film_details a obnovují se po 180 dnech
//             (chystané filmy po 30).
//   refresh – POST (V4.10, veřejná): obnoví až 20 filmů, které jsou na řadě (40 dní od poslední obnovy,
//             chystané po 7) – TMDB dovoluje mít údaje uložené nejvýš 6 měsíců. Volá ji každou hodinu
//             databáze (pg_cron) a jako pojistka admin panel. Klíč nepotřebuje: co je na řadě, určuje
//             databáze, takže opakované volání jen dřív skončí s prázdnou.
//   fill    – POST (V4.12.2, veřejná): doplní do katalogu až 20 nejznámějších filmů, které v něm chybí.
//             Volá ji každých 10 minut databáze, když doplňování v admin panelu běží. Jestli se má něco
//             dělat a co, určuje databáze (catalog_fill_claim) – cizí volání nic neurychlí.
//
// Hledání filmu (V4.4.6): když v daném roce nesedí název, zkusí se přesný název ±1 rok
// (TMDB má často rok premiéry na festivalu / v USA o rok jinak) – teprve pak první výsledek
// hledání; ten se v reportu označí „Title differs“ a import.sh ho vypíše ke kontrole.
//
// Tajemství (Supabase → Edge Functions → Secrets):
//   TMDB_READ_TOKEN – TMDB API Read Access Token
//   MMD_ADMIN_KEY   – heslo pro správcovské akce (import)
//
// V nastavení funkce musí být vypnuté "Verify JWT" – funkce si ověřuje
// přístup sama (x-admin-key), publishable key není JWT.
// =====================================================================

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

// ---------------------------------------------------------------------
// Typy
// ---------------------------------------------------------------------

/** Film v seed souboru */
interface SeedFilm {
  title: string;
  year?: number;
  tmdb?: number;       // přesné TMDB ID, když hledání podle názvu nestačí
  group?: string;
  optional?: boolean;
  story?: number;      // pořadí v příběhu (fáze 4)
  note?: string;       // poznámka ke kroku cesty (fáze 16 – V1.8)
  franchise?: string;  // série uvnitř kolekce pro pohled Groups (V3.0.1)
  label?: string;      // krátký popisek filmu v kolekci – Episode IV, Part 2… (V3.0.1)
  cover?: boolean;     // tenhle film je obal karty kolekce (V3.1.4; jinak první povinný film)
}

/** Univerzum v seed souboru */
interface SeedUniverse {
  slug: string;
  name: string;
  color?: string;      // #rrggbb
  kind?: "series" | "studio" | "genre" | "path" | "director" | "actor";
  categories?: string[];  // slugy kategorií (tabulka categories)
  description?: string;
  films: SeedFilm[];
}

/** Řádek tabulky films */
interface FilmRow {
  tmdb_id: number;
  title: string;
  original_title: string | null;
  release_date: string | null;
  runtime: number | null;
  poster_path: string | null;
  backdrop_path: string | null;
  overview: string | null;
  original_language: string | null;   // V4.4.6 – český film se v češtině ukáže pod původním názvem
  trailer_key?: string | null;        // V4.4.6 – YouTube (jen když ho TMDB poslal)
  trailer_checked_at?: string;
  tmdb_collection_id: number;   // série TMDB, 0 = žádná (V3.5.2.3 – hlídání nových dílů)
  translated_at: string;        // kdy se uložily překlady (V4.2.2)
  updated_at: string;
}

/** Řádek tabulky film_translations (V4.2.2) */
interface TranslationRow {
  tmdb_id: number;
  lang: string;
  title: string | null;
  overview: string | null;
}

/** Výsledek dohledání jednoho filmu */
type Resolved =
  | { status: "ok"; seed: SeedFilm; film: FilmRow; translations: TranslationRow[]; upcoming: boolean; warning?: string }
  | { status: "skipped"; seed: SeedFilm; title: string; releaseDate: string | null; reason: string }
  | { status: "not_found"; seed: SeedFilm; error: string };

// ---------------------------------------------------------------------
// Konfigurace
// ---------------------------------------------------------------------

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_LANGUAGE = "en-US";
const CONCURRENCY = 6; // kolik dotazů na TMDB běží najednou

/**
 * Jazyky aplikace (V4.2.2) a země, jejichž překlad TMDB má přednost (první = nejlepší):
 * španělština ze Španělska (web má es-ES), jinak latinskoamerická; němčina z Německa.
 */
const TRANSLATION_REGIONS: Record<string, string[]> = {
  cs: ["CZ"],
  de: ["DE", "AT", "CH"],
  es: ["ES", "MX"],
  uk: ["UA"],
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-admin-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

/** Vrátí tajemství, nebo vyhodí srozumitelnou chybu. */
function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret: ${name}`);
  return value;
}

/**
 * Klíč s plnými právy pro zápis do databáze.
 * Starší projekty mají SUPABASE_SERVICE_ROLE_KEY, novější SUPABASE_SECRET_KEYS (JSON).
 */
function getServiceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;

  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeys) {
    const parsed = JSON.parse(secretKeys) as Record<string, string>;
    const key = parsed["default"] ?? Object.values(parsed)[0];
    if (key) return key;
  }
  throw new Error("No service key available in the Edge Function environment");
}

function createAdminClient(): SupabaseClient {
  return createClient(requireEnv("SUPABASE_URL"), getServiceKey(), {
    auth: { persistSession: false },
  });
}

// ---------------------------------------------------------------------
// Pomocné funkce
// ---------------------------------------------------------------------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Porovnání názvů bez ohledu na velikost písmen, diakritiku a interpunkci. */
function normalizeTitle(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

/** Spustí úlohy s omezeným počtem souběžných běhů, výsledky drží pořadí. */
async function mapLimited<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

// ---------------------------------------------------------------------
// TMDB
// ---------------------------------------------------------------------

/** GET na TMDB API s tokenem; při překročení limitu (429) chvíli počká. */
async function tmdbGet<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(TMDB_BASE + path);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${requireEnv("TMDB_READ_TOKEN")}`,
        Accept: "application/json",
      },
    });
    if (response.status === 429) {
      await sleep(1000 * attempt);
      continue;
    }
    if (!response.ok) {
      throw new Error(`TMDB ${response.status} for ${path}`);
    }
    return (await response.json()) as T;
  }
  throw new Error(`TMDB rate limit for ${path}`);
}

interface TmdbSearchResult {
  id: number;
  title: string;
  original_title: string;
  release_date: string;
  popularity: number;
}

interface TmdbMovieDetails {
  id: number;
  title: string;
  original_title: string;
  release_date: string;
  runtime: number | null;
  poster_path: string | null;
  backdrop_path: string | null;
  overview: string;
  original_language?: string;
  status: string; // "Released", "Post Production", …
  belongs_to_collection?: { id: number; name: string } | null;
  translations?: TmdbTranslations;  // s append_to_response=translations (V4.2.2)
  videos?: TmdbVideos;              // s append_to_response=videos (V4.4.6)
  genres?: { id: number; name: string }[];                          // odsud dál jen pro film_details (V4.5)
  production_countries?: { iso_3166_1: string; name: string }[];
  production_companies?: { id: number; name: string }[];
  credits?: TmdbCredits;            // s append_to_response=credits
  adult?: boolean;
  keywords?: { keywords?: { id: number; name: string }[] };         // s append_to_response=keywords (V4.12.2)
}

interface TmdbCredits {
  cast?: { id: number; name: string; character?: string; profile_path: string | null; order: number }[];
  crew?: { id: number; name: string; job: string }[];
}

interface TmdbVideos {
  results: { key: string; site: string; type: string; official?: boolean; iso_639_1?: string; published_at?: string }[];
}

/**
 * Nejlepší trailer z videí TMDB (V4.4.6): YouTube, Trailer před Teaserem, oficiální
 * před neoficiálním, anglický před ostatními, novější před starším. null = žádný.
 */
export function pickTrailer(videos: TmdbVideos | undefined): string | null {
  const list = (videos?.results ?? []).filter((v) =>
    v.site === "YouTube" && /^[A-Za-z0-9_-]{6,20}$/.test(v.key) && (v.type === "Trailer" || v.type === "Teaser"));
  if (list.length === 0) return null;
  const score = (v: TmdbVideos["results"][number]) =>
    (v.type === "Trailer" ? 8 : 0) + (v.official ? 4 : 0) + (v.iso_639_1 === "en" ? 2 : 0);
  list.sort((a, b) => score(b) - score(a) || (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  return list[0].key;
}

interface TmdbTranslations {
  translations: {
    iso_639_1: string;
    iso_3166_1: string;
    data: { title?: string; overview?: string };
  }[];
}

/**
 * Z překladů TMDB vybere řádky pro jazyky aplikace. Název stejný jako anglický se neukládá
 * (title = null → web ukáže anglický); jazyk bez názvu i popisu se vynechá.
 */
function pickTranslations(tmdbId: number, englishTitle: string, data: TmdbTranslations | undefined): TranslationRow[] {
  const all = data?.translations ?? [];
  const rows: TranslationRow[] = [];
  for (const [lang, regions] of Object.entries(TRANSLATION_REGIONS)) {
    const candidates = all
      .filter((t) => t.iso_639_1 === lang)
      .sort((a, b) => rank(regions, a.iso_3166_1) - rank(regions, b.iso_3166_1));
    const title = candidates.map((t) => t.data?.title?.trim()).find(Boolean) ?? null;
    const overview = candidates.map((t) => t.data?.overview?.trim()).find(Boolean) ?? null;
    const localTitle = title && title !== englishTitle ? title : null;
    if (localTitle || overview) rows.push({ tmdb_id: tmdbId, lang, title: localTitle, overview });
  }
  return rows;
}

const rank = (regions: string[], region: string) => {
  const index = regions.indexOf(region);
  return index === -1 ? regions.length : index;
};

/** Uloží překlady filmů (V4.2.2). Starý překlad jazyka, který už TMDB nemá, zůstane. */
async function saveTranslations(db: SupabaseClient, rows: TranslationRow[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("film_translations")
      .upsert(rows.slice(i, i + 500), { onConflict: "tmdb_id,lang" });
    if (error) throw new Error(`translations upsert: ${error.message}`);
  }
}

/**
 * Najde film podle názvu a roku. Zkouší postupně: rok premiéry, libovolné vydání v daném roce,
 * bez roku. Přednost má přesná shoda názvu (i původního); bez roku jen s rokem ±1 (V4.4.6 –
 * TMDB má často rok o jeden jinak: festival / premiéra v USA). Až když přesná shoda nikde
 * není, vezme se první výsledek prvního hledání, které něco našlo (report: „Title differs“).
 */
async function searchMovie(title: string, year?: number): Promise<TmdbSearchResult | null> {
  const attempts: Record<string, string>[] = [];
  if (year) {
    attempts.push({ primary_release_year: String(year) });
    attempts.push({ year: String(year) });
  }
  attempts.push({});

  const wanted = normalizeTitle(title);
  const isExact = (r: TmdbSearchResult) =>
    normalizeTitle(r.title) === wanted || normalizeTitle(r.original_title) === wanted;
  const yearOf = (r: TmdbSearchResult) => (r.release_date ? Number(r.release_date.slice(0, 4)) : NaN);

  let fallback: TmdbSearchResult | null = null;
  for (const extra of attempts) {
    const data = await tmdbGet<{ results: TmdbSearchResult[] }>("/search/movie", {
      query: title,
      include_adult: "false",
      language: TMDB_LANGUAGE,
      ...extra,
    });
    if (data.results.length === 0) continue;

    const withYear = Object.keys(extra).length > 0;
    const exact = withYear || !year
      ? data.results.find(isExact)
      // bez roku: přesný název nejblíž hledanému roku, nejvýš ±1
      : data.results
        .filter((r) => isExact(r) && Math.abs(yearOf(r) - year) <= 1)
        .sort((a, b) => Math.abs(yearOf(a) - year) - Math.abs(yearOf(b) - year))[0];
    if (exact) return exact;
    fallback ??= data.results[0];
  }
  return fallback;
}

/** Dohledá jeden film ze seedu a připraví řádek pro tabulku films. */
async function resolveFilm(seed: SeedFilm): Promise<Resolved> {
  try {
    let tmdbId = seed.tmdb;
    let warning: string | undefined;

    if (!tmdbId) {
      const found = await searchMovie(seed.title, seed.year);
      if (!found) return { status: "not_found", seed, error: "No search results" };
      tmdbId = found.id;

      const foundYear = found.release_date ? Number(found.release_date.slice(0, 4)) : undefined;
      if (normalizeTitle(found.title) !== normalizeTitle(seed.title) &&
          normalizeTitle(found.original_title) !== normalizeTitle(seed.title)) {
        warning = `Title differs: matched "${found.title}" (${foundYear ?? "?"})`;
      } else if (seed.year && foundYear && foundYear !== seed.year) {
        warning = `Year differs: matched ${foundYear}`;
      }
    }

    // Překlady (V4.2.2) přijdou ve stejné odpovědi – žádný dotaz na TMDB navíc
    const details = await tmdbGet<TmdbMovieDetails>(`/movie/${tmdbId}`, {
      language: TMDB_LANGUAGE,
      append_to_response: "translations,videos",   // trailer (V4.4.6) ve stejné odpovědi
    });

    // Zrušený film se neukládá (jen do reportu)
    if (details.status === "Canceled") {
      return { status: "skipped", seed, title: details.title, releaseDate: details.release_date || null, reason: "canceled" };
    }
    // Ještě nevyšlo → Coming soon (V3.3). Rozhoduje i datum (V3.3.2): TMDB občas hlásí
    // „Released“ dřív, než je premiéra. V den premiéry ho web i postup berou jako vydaný samy
    // podle release_date; další import jen obnoví údaje a srovná příznak.
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = details.status !== "Released" || Boolean(details.release_date && details.release_date > today);

    const film = filmRow(details);
    const translations = pickTranslations(details.id, details.title, details.translations);
    return { status: "ok", seed, film, translations, upcoming, warning };
  } catch (error) {
    return { status: "not_found", seed, error: String(error) };
  }
}

// ---------------------------------------------------------------------
// Import univerz
// ---------------------------------------------------------------------

/** Importuje jedno univerzum: filmy, univerzum, položky; smaže položky, které v seedu nejsou. */
/** Řádek tabulky films z detailu TMDB (s append_to_response=translations,videos). */
function filmRow(details: TmdbMovieDetails): FilmRow {
  const now = new Date().toISOString();
  return {
    tmdb_id: details.id,
    title: details.title,
    original_title: details.original_title || null,
    release_date: details.release_date || null,
    runtime: details.runtime || null,
    poster_path: details.poster_path,
    backdrop_path: details.backdrop_path,
    overview: details.overview || null,
    original_language: details.original_language || null,
    trailer_key: pickTrailer(details.videos),
    trailer_checked_at: now,
    tmdb_collection_id: details.belongs_to_collection?.id ?? 0,
    translated_at: now,
    updated_at: now,
  };
}

async function importUniverse(db: SupabaseClient, universe: SeedUniverse, sortOrder: number) {
  const resolved = await mapLimited(universe.films, CONCURRENCY, resolveFilm);
  const ok = resolved.filter((r): r is Extract<Resolved, { status: "ok" }> => r.status === "ok");

  // 1. Filmy (stejný film může být v seedu víckrát – v různých univerzech)
  if (ok.length > 0) {
    const films = [...new Map(ok.map((r) => [r.film.tmdb_id, r.film])).values()];
    const { error } = await db.from("films").upsert(films, { onConflict: "tmdb_id" });
    if (error) throw new Error(`films upsert (${universe.slug}): ${error.message}`);
    const translations = [...new Map(ok.flatMap((r) => r.translations).map((t) => [`${t.tmdb_id}|${t.lang}`, t])).values()];
    await saveTranslations(db, translations);
  }

  // 2. Univerzum (obal = film označený "cover": true, jinak první povinný film;
  //    chystaný film obalem není – často nemá ani plakát)
  const released = ok.filter((r) => !r.upcoming);
  const cover = released.find((r) => r.seed.cover) ?? released.find((r) => !r.seed.optional) ?? released[0];
  const { data: universeRow, error: universeError } = await db
    .from("universes")
    .upsert(
      {
        slug: universe.slug,
        name: universe.name,
        description: universe.description ?? null,
        color: universe.color ?? null,
        kind: universe.kind ?? "series",
        cover_tmdb_id: cover?.film.tmdb_id ?? null,
        sort_order: sortOrder,
        source: "seed",           // seed je teď aktuální → kolekce už není „upravená v aplikaci“ (V3.5.2.1)
      },
      { onConflict: "slug" },
    )
    .select("id")
    .single();
  if (universeError) throw new Error(`universe upsert (${universe.slug}): ${universeError.message}`);

  // 2b. Kategorie – když je seed uvádí, nahradí přiřazení kolekce
  if (universe.categories) {
    const { data: categoryRows, error: categoryError } = await db
      .from("categories")
      .select("id, slug")
      .in("slug", universe.categories);
    if (categoryError) throw new Error(`categories (${universe.slug}): ${categoryError.message}`);

    const missing = universe.categories.filter((slug) => !categoryRows?.some((c) => c.slug === slug));
    if (missing.length > 0) throw new Error(`Unknown categories (${universe.slug}): ${missing.join(", ")}`);

    const { error: clearError } = await db.from("universe_categories").delete().eq("universe_id", universeRow.id);
    if (clearError) throw new Error(`categories clear (${universe.slug}): ${clearError.message}`);
    if (categoryRows.length > 0) {
      const { error: linkError } = await db.from("universe_categories")
        .insert(categoryRows.map((c) => ({ universe_id: universeRow.id, category_id: c.id })));
      if (linkError) throw new Error(`categories link (${universe.slug}): ${linkError.message}`);
    }
  }

  // 3. Položky univerza v pořadí ze seedu (pořadí vydání)
  const items = ok.map((r, index) => ({
    universe_id: universeRow.id,
    tmdb_id: r.film.tmdb_id,
    release_order: index + 1,
    story_order: r.seed.story ?? null,
    group_label: r.seed.group ?? null,
    is_optional: r.seed.optional ?? false,
    note: r.seed.note ?? null,
    franchise: r.seed.franchise ?? null,
    label: r.seed.label ?? null,
    is_upcoming: r.upcoming,
    source: "seed",             // film už je v seedu → obyčejná položka (V3.5.2)
  }));
  const uniqueItems = [...new Map(items.map((i) => [i.tmdb_id, i])).values()];

  if (uniqueItems.length > 0) {
    const { error } = await db
      .from("universe_items")
      .upsert(uniqueItems, { onConflict: "universe_id,tmdb_id" });
    if (error) throw new Error(`items upsert (${universe.slug}): ${error.message}`);
  }

  // 4. Smazat položky, které už v seedu nejsou (seed je zdroj pravdy).
  //    Výjimka (V3.5.2): položky změněné v aplikaci (source = 'request' / 'admin') zůstávají –
  //    do seedu je dopíše scripts/sync-seed.sh; řadí se za filmy ze seedu.
  const keepIds = uniqueItems.map((i) => i.tmdb_id);
  let deleteQuery = db.from("universe_items").delete().eq("universe_id", universeRow.id).eq("source", "seed");
  if (keepIds.length > 0) deleteQuery = deleteQuery.not("tmdb_id", "in", `(${keepIds.join(",")})`);
  const { error: deleteError } = await deleteQuery;
  if (deleteError) throw new Error(`items cleanup (${universe.slug}): ${deleteError.message}`);

  const { data: fromRequests, error: keptError } = await db
    .from("universe_items")
    .select("id, release_order")
    .eq("universe_id", universeRow.id)
    .neq("source", "seed")
    .order("release_order");
  if (keptError) throw new Error(`request items (${universe.slug}): ${keptError.message}`);
  for (const [index, item] of (fromRequests ?? []).entries()) {
    const { error } = await db.from("universe_items")
      .update({ release_order: uniqueItems.length + index + 1 }).eq("id", item.id);
    if (error) throw new Error(`request items order (${universe.slug}): ${error.message}`);
  }

  // 5. Záznamy o odebraných filmech jsou vyřízené – seed je aktuální (V3.5.2.1)
  const { error: removalError } = await db.from("seed_removals").delete().eq("universe_slug", universe.slug);
  if (removalError) throw new Error(`seed removals (${universe.slug}): ${removalError.message}`);

  // Report – jen to, co stojí za kontrolu
  return {
    slug: universe.slug,
    imported: uniqueItems.length,
    fromRequests: fromRequests?.length ?? 0,
    comingSoon: ok
      .filter((r) => r.upcoming)
      .map((r) => `${r.film.title} (${r.film.release_date ?? `${r.seed.year ?? "?"}, date TBA`})`),
    warnings: ok
      .filter((r) => r.warning)
      .map((r) => `${r.seed.title} (${r.seed.year}) → ${r.warning} [tmdb ${r.film.tmdb_id}]`),
    skipped: resolved
      .filter((r): r is Extract<Resolved, { status: "skipped" }> => r.status === "skipped")
      .map((r) => `${r.title} (${r.releaseDate ?? "date TBA"}): ${r.reason}`),
    notFound: resolved
      .filter((r): r is Extract<Resolved, { status: "not_found" }> => r.status === "not_found")
      .map((r) => `${r.seed.title} (${r.seed.year}): ${r.error}`),
  };
}

async function handleImport(request: Request, url: URL): Promise<Response> {
  if (request.headers.get("x-admin-key") !== requireEnv("MMD_ADMIN_KEY")) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);

  const body = (await request.json()) as { universes?: SeedUniverse[] };
  if (!Array.isArray(body.universes)) return json({ error: "Body must contain 'universes'" }, 400);

  const only = url.searchParams.get("only");
  const db = createAdminClient();
  const report = [];

  for (let index = 0; index < body.universes.length; index++) {
    const universe = body.universes[index];
    if (only && universe.slug !== only) continue;
    report.push(await importUniverse(db, universe, (index + 1) * 10));
  }

  // Plný import: záznamy o kolekcích, které v seedu nejsou (smazané), už nejsou potřeba
  if (!only) {
    const slugs = body.universes.map((u) => u.slug).filter((slug) => /^[a-z0-9-]+$/.test(slug));
    let cleanup = db.from("seed_removals").delete();
    cleanup = slugs.length > 0 ? cleanup.not("universe_slug", "in", `(${slugs.join(",")})`) : cleanup.neq("id", 0);
    const { error } = await cleanup;
    if (error) throw new Error(`seed removals cleanup: ${error.message}`);
  }

  return json({
    ok: true,
    totalImported: report.reduce((sum, r) => sum + r.imported, 0),
    universes: report,
  });
}

// ---------------------------------------------------------------------
// Překlady filmů (V4.2.2) – filmy, které ještě přeložené nejsou
// (uložené před V4.2.2, přidané z požadavků bez kolekce…). Po dávkách, ať se vejde
// do časového limitu Edge Function; scripts/translate.sh volá, dokud něco zbývá.
// ---------------------------------------------------------------------

async function handleTranslate(request: Request, url: URL): Promise<Response> {
  if (request.headers.get("x-admin-key") !== requireEnv("MMD_ADMIN_KEY")) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);

  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 150, 1), 400);
  const db = createAdminClient();
  const { data: films, error } = await db
    .from("films")
    .select("tmdb_id, title")
    .is("translated_at", null)
    .order("tmdb_id")
    .limit(limit);
  if (error) throw new Error(`untranslated films: ${error.message}`);
  const list = (films ?? []) as { tmdb_id: number; title: string }[];

  const failed: string[] = [];
  const results = await mapLimited(list, CONCURRENCY, async (film) => {
    try {
      // Detail s překlady (jeden dotaz) – od V4.4.6 kvůli původnímu jazyku filmu
      const data = await tmdbGet<TmdbMovieDetails>(`/movie/${film.tmdb_id}`, {
        language: TMDB_LANGUAGE,
        append_to_response: "translations",
      });
      return { film, rows: pickTranslations(film.tmdb_id, film.title, data.translations), language: data.original_language || null };
    } catch (tmdbError) {
      failed.push(`${film.title} [tmdb ${film.tmdb_id}]: ${String(tmdbError)}`);
      return null;
    }
  });
  const done = results.filter((r): r is NonNullable<typeof r> => r !== null);
  await saveTranslations(db, done.flatMap((r) => r.rows));

  // Film, který TMDB nenajde (404), se označí také – jinak by ho každá dávka zkoušela znovu
  const notFound = list.filter((f) => failed.some((line) => line.includes(`[tmdb ${f.tmdb_id}]`) && line.includes("TMDB 404")));
  const markIds = [...done.map((r) => r.film.tmdb_id), ...notFound.map((f) => f.tmdb_id)];
  if (markIds.length > 0) {
    const { error: markError } = await db.from("films")
      .update({ translated_at: new Date().toISOString() })
      .in("tmdb_id", markIds);
    if (markError) throw new Error(`translated_at: ${markError.message}`);
  }
  // Původní jazyk (V4.4.6) – jedna úprava pro každý jazyk
  const byLanguage = new Map<string, number[]>();
  for (const r of done) {
    if (r.language && /^[a-z]{2}$/.test(r.language)) byLanguage.set(r.language, [...(byLanguage.get(r.language) ?? []), r.film.tmdb_id]);
  }
  for (const [language, ids] of byLanguage) {
    const { error: languageError } = await db.from("films").update({ original_language: language }).in("tmdb_id", ids);
    if (languageError) throw new Error(`original_language: ${languageError.message}`);
  }

  const { count, error: countError } = await db
    .from("films")
    .select("tmdb_id", { count: "exact", head: true })
    .is("translated_at", null);
  if (countError) throw new Error(`remaining: ${countError.message}`);

  return json({
    ok: true,
    translated: done.length,
    titles: done.reduce((sum, r) => sum + r.rows.filter((t) => t.title).length, 0),
    remaining: count ?? 0,
    failed,
  });
}

// ---------------------------------------------------------------------
// Trailer pro detail filmu (V4.4.6) – veřejná akce, bez klíče správce
//
// GET ?action=film-trailer&id=603 → { key: "vKQi3bBA1y8" | null }
// Jen pro filmy, které už v katalogu jsou (nejde použít jako volný přístup k TMDB).
// Výsledek se uloží do films.trailer_key; film bez traileru se zkusí znovu po 30 dnech.
// ---------------------------------------------------------------------

const TRAILER_RECHECK_DAYS = 30;

async function handleFilmTrailer(url: URL): Promise<Response> {
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return json({ error: "Invalid id" }, 400);

  const db = createAdminClient();
  const { data: film, error } = await db
    .from("films")
    .select("tmdb_id, trailer_key, trailer_checked_at")
    .eq("tmdb_id", id)
    .maybeSingle();
  if (error) throw new Error(`film: ${error.message}`);
  if (!film) return json({ error: "Not in the catalog" }, 404);

  const checked = film.trailer_checked_at ? Date.parse(film.trailer_checked_at) : 0;
  const fresh = film.trailer_key || Date.now() - checked < TRAILER_RECHECK_DAYS * 86_400_000;
  if (checked && fresh) return json({ key: film.trailer_key ?? null, cached: true });

  const videos = await tmdbGet<TmdbVideos>(`/movie/${id}/videos`);
  const key = pickTrailer(videos);
  const { error: saveError } = await db.from("films")
    .update({ trailer_key: key, trailer_checked_at: new Date().toISOString() })
    .eq("tmdb_id", id);
  if (saveError) throw new Error(`trailer save: ${saveError.message}`);
  return json({ key, cached: false });
}

// ---------------------------------------------------------------------
// Údaje pro stránku filmu (V4.5) – veřejná akce, bez klíče správce
//
// GET ?action=film-details&id=603 → { details: řádek tabulky film_details, cached }
// Jen pro filmy z katalogu (nejde použít jako volný přístup k TMDB). Obnova: vydaný film
// po 180 dnech, chystaný po 30 (obsazení se ještě mění) – stejné pravidlo má web
// (needsDetailsLookup v web/js/film-page-data.js).
// ---------------------------------------------------------------------

const DETAILS_MAX_ACTORS = 30;
const DETAILS_RECHECK_DAYS = { released: 180, upcoming: 30 };

/** Profese z TMDB, které stránka filmu ukazuje; pořadí = pořadí na stránce. */
const CREW_ROLES: [role: string, jobs: string[]][] = [
  ["director", ["Director"]],
  ["writer", ["Screenplay", "Writer", "Story"]],
  ["music", ["Original Music Composer"]],
  ["camera", ["Director of Photography"]],
];

interface FilmDetailsRow {
  tmdb_id: number;
  genres: number[];
  countries: string[];
  studios: { id: number; name: string }[];
  actors: { id: number; name: string; character: string | null; photo: string | null }[];
  crew: { id: number; name: string; role: string }[];
  fetched_at: string;
}

/** Z odpovědi TMDB vybere jen to, co stránka filmu potřebuje. */
function pickFilmDetails(tmdbId: number, movie: TmdbMovieDetails): FilmDetailsRow {
  const crew = CREW_ROLES.flatMap(([role, jobs]) => {
    const people = (movie.credits?.crew ?? []).filter((c) => jobs.includes(c.job));
    // Jeden člověk může mít víc profesí ve stejné skupině (Writer i Screenplay) – ukázat jednou
    return [...new Map(people.map((c) => [c.id, { id: c.id, name: c.name, role }])).values()];
  });
  return {
    tmdb_id: tmdbId,
    genres: (movie.genres ?? []).map((g) => g.id),
    countries: (movie.production_countries ?? []).map((c) => c.iso_3166_1),
    studios: (movie.production_companies ?? []).map((c) => ({ id: c.id, name: c.name })),
    actors: [...(movie.credits?.cast ?? [])]
      .sort((a, b) => a.order - b.order)
      .slice(0, DETAILS_MAX_ACTORS)
      .map((c) => ({ id: c.id, name: c.name, character: c.character || null, photo: c.profile_path ?? null })),
    crew,
    fetched_at: new Date().toISOString(),
  };
}

async function handleFilmDetails(url: URL): Promise<Response> {
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return json({ error: "Invalid id" }, 400);

  const db = createAdminClient();
  const { data: film, error } = await db.from("films").select("tmdb_id, release_date").eq("tmdb_id", id).maybeSingle();
  if (error) throw new Error(`film: ${error.message}`);
  if (!film) return json({ error: "Not in the catalog" }, 404);

  const { data: saved, error: savedError } = await db.from("film_details").select("*").eq("tmdb_id", id).maybeSingle();
  if (savedError) throw new Error(`details: ${savedError.message}`);
  const released = film.release_date && film.release_date <= new Date().toISOString().slice(0, 10);
  const maxAge = DETAILS_RECHECK_DAYS[released ? "released" : "upcoming"] * 86_400_000;
  if (saved && Date.now() - Date.parse(saved.fetched_at) < maxAge) return json({ details: saved, cached: true });

  let movie: TmdbMovieDetails;
  try {
    movie = await tmdbGet<TmdbMovieDetails>(`/movie/${id}`, { language: TMDB_LANGUAGE, append_to_response: "credits" });
  } catch (tmdbError) {
    if (saved) return json({ details: saved, cached: true });     // výpadek TMDB – lepší starší údaje než žádné
    throw tmdbError;
  }
  const details = pickFilmDetails(id, movie);
  const { error: saveError } = await db.from("film_details").upsert(details);
  if (saveError) throw new Error(`details save: ${saveError.message}`);
  return json({ details, cached: false });
}

// ---------------------------------------------------------------------
// Obnova uložených dat (V4.10) – veřejná akce, bez klíče správce
//
// POST ?action=refresh → { refreshed, missing, failed }
// Co je na řadě, určuje databázová funkce tmdb_refresh_due. Film, který na TMDB už není, se
// nemaže (lidé ho můžou mít v deníku), jen se označí. Výpadek TMDB = zkusí se příště.
// ---------------------------------------------------------------------

const REFRESH_BATCH = 20;      // limit Edge Function je 2 s procesoru na jedno volání

async function handleRefresh(request: Request): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  const db = createAdminClient();
  const { data, error } = await db.rpc("tmdb_refresh_due", { p_limit: REFRESH_BATCH });
  if (error) throw new Error(`refresh due: ${error.message}`);
  const due = (data ?? []) as { tmdb_id: number; in_catalog: boolean }[];

  const results = await mapLimited(due, CONCURRENCY, async (item) => {
    try {
      const movie = await tmdbGet<TmdbMovieDetails>(`/movie/${item.tmdb_id}`, {
        language: TMDB_LANGUAGE,
        ...(item.in_catalog ? { append_to_response: "translations,videos,credits" } : {}),
      });
      return { ...item, movie, missing: false };
    } catch (tmdbError) {
      return { ...item, movie: null, missing: String(tmdbError).includes("TMDB 404") };
    }
  });
  const now = new Date().toISOString();

  // Filmy z katalogu – řádek ve films jako poslední: teprve ten film označí za obnovený
  const films = results.flatMap((r) => (r.in_catalog && r.movie ? [r.movie] : []));
  if (films.length > 0) {
    const ids = films.map((m) => m.id);
    const { error: detailsError } = await db.from("film_details").upsert(films.map((m) => pickFilmDetails(m.id, m)));
    if (detailsError) throw new Error(`refresh details: ${detailsError.message}`);
    const translations = films.flatMap((m) => pickTranslations(m.id, m.title, m.translations));
    await saveTranslations(db, translations);
    await removeOldTranslations(db, ids, translations);
    const { error: filmsError } = await db.from("films").upsert(
      films.map((m) => ({ ...filmRow(m), refresh_checked_at: now, tmdb_missing_at: null })),
      { onConflict: "tmdb_id" },
    );
    if (filmsError) throw new Error(`refresh films: ${filmsError.message}`);
    const { error: copiesError } = await db.rpc("tmdb_refresh_copies", { p_ids: ids });
    if (copiesError) throw new Error(`refresh copies: ${copiesError.message}`);
  }
  const missingFilms = results.filter((r) => r.in_catalog && r.missing).map((r) => r.tmdb_id);
  if (missingFilms.length > 0) {
    const { error: checkedError } = await db.from("films").update({ refresh_checked_at: now }).in("tmdb_id", missingFilms);
    if (checkedError) throw new Error(`refresh missing: ${checkedError.message}`);
    const { error: missingError } = await db.from("films").update({ tmdb_missing_at: now })
      .in("tmdb_id", missingFilms).is("tmdb_missing_at", null);
    if (missingError) throw new Error(`refresh missing: ${missingError.message}`);
  }

  // Filmy mimo katalog (požadavky, nabídky nových dílů)
  for (const r of results) {
    if (r.in_catalog || (!r.movie && !r.missing)) continue;
    const values = r.movie
      ? { title: r.movie.title, release_date: r.movie.release_date || null, poster_path: r.movie.poster_path, refreshed_at: now }
      : { poster_path: null, refreshed_at: now };
    for (const table of ["film_request_items", "series_updates"]) {
      const { error: otherError } = await db.from(table).update(values).eq("tmdb_id", r.tmdb_id);
      if (otherError) throw new Error(`refresh ${table}: ${otherError.message}`);
    }
  }

  return json({
    refreshed: results.filter((r) => r.movie).length,
    missing: results.filter((r) => r.missing).length,
    failed: results.filter((r) => !r.movie && !r.missing).length,
  });
}

// ---------------------------------------------------------------------
// Hromadné doplnění katalogu (V4.12.2) – veřejná akce, bez klíče správce
//
// POST ?action=fill → { run, found, added, skipped, failed, filed }
// Databáze řekne, které stránky hledání dohledat do fronty a kolik filmů uložit. Do kolekcí je
// zařadí taky ona (catalog_fill_save). Výpadek TMDB = film i stránka zůstanou na příště.
// ---------------------------------------------------------------------

const FILL_MIN_RUNTIME = 60;
const FILL_BLOCKED_KEYWORDS = ["softcore", "hentai", "pink film"];   // include_adult=false je nezachytí

/** Podmínky hledání v TMDB pro zdroje z tabulky catalog_fill_sources. */
function fillSearch(source: string): Record<string, string> | null {
  const now = Date.now();
  const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  const upcoming = { sort_by: "popularity.desc", "primary_release_date.gte": day(1), "primary_release_date.lte": day(730) };
  const released = { sort_by: "vote_count.desc", "primary_release_date.lte": day(0), "with_runtime.gte": String(FILL_MIN_RUNTIME) };
  switch (source) {
    case "upcoming": return upcoming;
    case "upcoming-czech": return { ...upcoming, with_original_language: "cs" };
    case "czech": return { ...released, with_original_language: "cs" };
    case "slovak": return { ...released, with_original_language: "sk" };
    case "world-classic": return { ...released, "vote_count.gte": "50", "primary_release_date.lte": "1999-12-31" };
    case "world": return { ...released, "vote_count.gte": "50", "primary_release_date.gte": "2000-01-01" };
    default: return null;
  }
}

/** Proč film do katalogu nepatří; null = patří. */
function fillRejection(movie: TmdbMovieDetails, upcoming: boolean): string | null {
  const unreleased = !movie.release_date || movie.release_date > new Date().toISOString().slice(0, 10);
  if (movie.adult || movie.keywords?.keywords?.some((k) => FILL_BLOCKED_KEYWORDS.includes(k.name.toLowerCase()))) return "adult";
  if (movie.status === "Canceled") return "canceled";
  if (movie.status === "Rumored") return "only a rumor";
  if (!movie.poster_path) return "no poster";
  if (upcoming && !unreleased) return "already released";
  if (!upcoming && unreleased) return "not released";
  if (movie.runtime ? movie.runtime < FILL_MIN_RUNTIME : !upcoming) return "too short";
  return null;
}

/** „TMDB 500“ z chyby „Error: TMDB 500 for /movie/1“. */
const tmdbReason = (error: unknown) => String(error).replace(/^Error: /, "").replace(/ for \/.*$/, "").slice(0, 200);

/** Dohledá stránky do fronty; vrací počet nalezených filmů a první chybu TMDB. */
async function fillQueue(db: SupabaseClient, scan: { source: string; page: number }[]) {
  const known = scan.flatMap((item) => {
    const params = fillSearch(item.source);
    return params ? [{ ...item, params }] : [];
  });
  const pages = await mapLimited(known, CONCURRENCY, async ({ source, page, params }) => {
    try {
      const data = await tmdbGet<{ results: (TmdbSearchResult & { poster_path: string | null })[]; total_pages: number }>(
        "/discover/movie", { language: TMDB_LANGUAGE, include_adult: "false", page: String(page), ...params });
      return { source, page, data, error: null };
    } catch (error) {
      return { source, page, data: null, error: tmdbReason(error) };
    }
  });

  let found = 0;
  const failed = new Set<string>();      // po chybě zdroj nepokračuje, jinak by stránka vypadla
  for (const { source, page, data } of pages) {
    if (!data) failed.add(source);
    if (!data || failed.has(source)) continue;
    const films = data.results.filter((f) => f.poster_path).map((f) => ({ id: f.id, title: f.title }));
    const { error } = await db.rpc("catalog_fill_found", { p_source: source, p_page: page, p_total_pages: data.total_pages, p_films: films });
    if (error) throw new Error(`fill found: ${error.message}`);
    found += films.length;
  }
  return { found, error: pages.find((p) => p.error)?.error ?? null };
}

async function handleFill(request: Request): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  const db = createAdminClient();
  const { data: claim, error: claimError } = await db.rpc("catalog_fill_claim");
  if (claimError) throw new Error(`fill claim: ${claimError.message}`);
  if (!claim?.run) return json({ run: false });

  const queue = await fillQueue(db, claim.scan);
  const { data: next, error: nextError } = await db.rpc("catalog_fill_next", { p_limit: claim.limit, p_upcoming_only: claim.upcoming_only });
  if (nextError) throw new Error(`fill next: ${nextError.message}`);

  const results = await mapLimited((next ?? []) as { tmdb_id: number; upcoming: boolean }[], CONCURRENCY, async (item) => {
    try {
      const movie = await tmdbGet<TmdbMovieDetails>(`/movie/${item.tmdb_id}`, {
        language: TMDB_LANGUAGE, append_to_response: "translations,videos,credits,keywords",
      });
      const reason = fillRejection(movie, item.upcoming);
      return { id: item.tmdb_id, status: reason ? "skipped" : "added", ...(reason ? { reason } : {}), movie };
    } catch (error) {
      const reason = tmdbReason(error);
      return reason === "TMDB 404"
        ? { id: item.tmdb_id, status: "skipped", reason: "not on TMDB", movie: null }
        : { id: item.tmdb_id, status: "failed", reason, movie: null };
    }
  });

  const films = results.flatMap((r) => (r.status === "added" && r.movie ? [r.movie] : []));
  if (films.length > 0) {
    const { error: filmsError } = await db.from("films").upsert(films.map(filmRow), { onConflict: "tmdb_id" });
    if (filmsError) throw new Error(`fill films: ${filmsError.message}`);
    const { error: detailsError } = await db.from("film_details").upsert(films.map((m) => pickFilmDetails(m.id, m)));
    if (detailsError) throw new Error(`fill details: ${detailsError.message}`);
    await saveTranslations(db, films.flatMap((m) => pickTranslations(m.id, m.title, m.translations)));
  }

  const report = results.map(({ movie: _movie, ...result }) => result);
  // Chyba hledání nepatří k žádnému filmu – id 0 ji jen dostane do stavu pro admin panel
  if (queue.error) report.push({ id: 0, status: "failed", reason: queue.error });
  const { data: filed, error: saveError } = await db.rpc("catalog_fill_save", { p_results: report });
  if (saveError) throw new Error(`fill save: ${saveError.message}`);

  const count = (status: string) => results.filter((r) => r.status === status).length;
  return json({ run: true, found: queue.found, added: count("added"), skipped: count("skipped"), failed: count("failed"), filed });
}

/** Smaže překlady, které TMDB k filmu už nemá – jinak by u nás zůstaly bez obnovy. */
async function removeOldTranslations(db: SupabaseClient, ids: number[], fresh: TranslationRow[]) {
  const { data, error } = await db.from("film_translations").select("tmdb_id, lang").in("tmdb_id", ids);
  if (error) throw new Error(`translations: ${error.message}`);
  const keep = new Set(fresh.map((t) => `${t.tmdb_id}|${t.lang}`));
  for (const old of (data ?? []) as { tmdb_id: number; lang: string }[]) {
    if (keep.has(`${old.tmdb_id}|${old.lang}`)) continue;
    const { error: deleteError } = await db.from("film_translations").delete().eq("tmdb_id", old.tmdb_id).eq("lang", old.lang);
    if (deleteError) throw new Error(`old translation: ${deleteError.message}`);
  }
}

// ---------------------------------------------------------------------
// Synchronizace seedu (V3.5.2, rozšířeno ve V3.5.2.1): změny z aplikace → universes.json
//
// POST ?action=seed-sync, tělo = text supabase/seed/universes.json (jak je na disku).
// Do seedu se propíše vše, co se změnilo v aplikaci:
//   • filmy přijaté z požadavků a kolekce vytvořené ze série TMDB,
//   • úpravy v admin panelu – přidání, úprava, přesun a odebrání filmu, úprava kolekce
//     (název, popis, barva, typ, kategorie, obal), nová a smazaná kolekce.
// Mění se jen bloky dotčených kolekcí; řádky filmů, které se nezměnily, zůstanou
// do písmene stejné (diff v gitu ukáže jen skutečné změny). Pořadí filmů = pořadí
// v databázi (nové filmy se tam řadí podle data premiéry).
// Vrací upravený text souboru (text/plain) a v hlavičkách:
//   X-Seed-Changed / X-Seed-Added / X-Seed-Removed – počet změněných / nových / smazaných kolekcí,
//   X-Seed-Slugs – jejich adresy (slugy) oddělené čárkou.
// Volá ho scripts/sync-seed.sh (a ten i scripts/import.sh před importem).
// ---------------------------------------------------------------------

/** Položka kolekce z databáze. */
export interface SyncItem {
  tmdb_id: number;
  title: string;
  original_title: string | null;
  release_date: string | null;
  release_order: number;
  story_order: number | null;
  group_label: string | null;
  is_optional: boolean;
  is_upcoming: boolean;
  franchise: string | null;
  label: string | null;
  note: string | null;
  source: string;           // seed | request | admin
}

/** Kolekce z databáze, kterou je potřeba do seedu propsat. */
export interface SyncUniverse {
  slug: string;
  name: string;
  kind: string;
  color: string | null;
  description: string | null;
  categories: string[];
  cover_tmdb_id: number | null;
  source: string;           // seed | app
  items: SyncItem[];
}

/** Odebraný film (podle záznamu v seed_removals) – údaje pro nalezení řádku v seedu. */
export interface SyncRemoval {
  tmdb_id: number;
  title: string | null;
  original_title: string | null;
  release_date: string | null;
}

export interface SyncPlan {
  universes: SyncUniverse[];                 // dotčené kolekce (v seedu i nové)
  removals: Map<string, SyncRemoval[]>;      // slug → odebrané filmy
  removedUniverses: string[];                // smazané kolekce (slugy)
}

const yearOf = (date: string | null) => (date ? Number(date.slice(0, 4)) : undefined);

/** Objekt → řádek ve stylu seedu: { "title": "X", "year": 2024 } */
function formatSeedObject(obj: Record<string, unknown>): string {
  return `{ ${Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")} }`;
}

/** Hodnota hlavičky kolekce ve stylu seedu (kategorie jako ["a", "b"]). */
function formatSeedValue(value: unknown): string {
  return Array.isArray(value) ? `[${value.map((v) => JSON.stringify(v)).join(", ")}]` : JSON.stringify(value);
}

/**
 * Film ze seedu (nebo nový) doplněný o údaje z databáze. Klíče, které v řádku už jsou,
 * zůstanou na svém místě (nezměněný řádek vyjde do písmene stejně), nové přibudou na konec.
 * cover: true / false = nastavit / odebrat "cover"; null = nechat, jak je.
 */
function mergeSeedFilm(original: Record<string, unknown> | null, item: SyncItem, cover: boolean | null): Record<string, unknown> {
  const out: Record<string, unknown> = original ? { ...original } : { title: item.title };
  if (!original) {
    const year = yearOf(item.release_date);
    if (year) out.year = year;
    out.tmdb = item.tmdb_id;
  }
  const fields: [string, unknown][] = [
    ["group", item.group_label],
    ["story", item.story_order],
    ["optional", item.is_optional ? true : null],
    ["franchise", item.franchise],
    ["label", item.label],
    ["note", item.note],
  ];
  for (const [key, value] of fields) {
    if (value === null || value === undefined || value === "") delete out[key];
    else out[key] = value;
  }
  if (cover === true) out.cover = true;
  if (cover === false) delete out.cover;
  return out;
}

/** Řádek nového filmu (kolekce ze série, film z požadavku). */
export function seedFilmLine(item: SyncItem, indent: string): string {
  return indent + formatSeedObject(mergeSeedFilm(null, item, null));
}

const sameTitle = (a: unknown, b: string | null | undefined) =>
  typeof a === "string" && !!b && normalizeTitle(a) === normalizeTitle(b);

/** Odpovídá řádek seedu filmu? (TMDB ID, nebo název / původní název a rok) */
function seedMatches(obj: Record<string, unknown> | null, film: { tmdb_id: number; title: string | null; original_title: string | null; release_date: string | null }): boolean {
  if (!obj) return false;
  if (typeof obj.tmdb === "number") return obj.tmdb === film.tmdb_id;
  const year = yearOf(film.release_date);
  return (sameTitle(obj.title, film.title) || sameTitle(obj.title, film.original_title)) &&
    (obj.year === undefined || year === undefined || obj.year === year);
}

/** Kde v řádcích leží blok kolekce: { start: "{", end: "}" / "}," }. */
function findBlock(lines: string[], slug: string): { start: number; end: number } | null {
  const slugPattern = new RegExp(`^\\s*"slug":\\s*${JSON.stringify(slug).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*,?\\s*$`);
  const slugLine = lines.findIndex((line) => slugPattern.test(line));
  if (slugLine < 0) return null;
  let start = slugLine - 1;
  while (start >= 0 && !/^\s*\{\s*$/.test(lines[start])) start--;
  if (start < 0) return null;
  const indent = lines[start].match(/^\s*/)![0];
  let end = slugLine + 1;
  while (end < lines.length && !new RegExp(`^${indent}\\},?\\s*$`).test(lines[end])) end++;
  return end < lines.length ? { start, end } : null;
}

/** Nový text bloku kolekce, která v seedu je (hlavička + filmy podle databáze). */
function rebuildBlock(block: string[], universe: SyncUniverse, removals: SyncRemoval[]): string[] {
  const filmsLine = block.findIndex((line) => /^\s*"films":\s*\[/.test(line));
  if (filmsLine < 0) return block;
  const keyIndent = block[filmsLine].match(/^\s*/)![0];

  // Pole "films" (i prázdné na jednom řádku)
  let closeLine: number;
  let filmTexts: string[];
  let closeText: string;
  if (/\[\s*\]/.test(block[filmsLine])) {
    closeLine = filmsLine;
    filmTexts = [];
    closeText = `${keyIndent}]${block[filmsLine].replace(/^.*\[\s*\]/, "")}`;
  } else {
    closeLine = block.findIndex((line, i) => i > filmsLine && /^\s*\],?\s*$/.test(line));
    if (closeLine < 0) return block;
    filmTexts = block.slice(filmsLine + 1, closeLine).filter((line) => line.trim() !== "");
    closeText = block[closeLine];
  }
  const filmIndent = filmTexts[0]?.match(/^\s*/)![0] ?? `${keyIndent}  `;

  // --- hlavička (jen u kolekce upravené v aplikaci) ---
  let header = block.slice(1, filmsLine);
  if (universe.source === "app") {
    const values: Record<string, unknown> = {
      name: universe.name,
      kind: universe.kind || "series",
      categories: universe.categories,
      color: universe.color,
      description: universe.description,
    };
    const seen = new Set<string>();
    header = header.flatMap((line) => {
      const match = line.match(/^(\s*)"([^"]+)":/);
      if (!match || !(match[2] in values)) return [line];
      seen.add(match[2]);
      const value = values[match[2]];
      if (value === null || value === undefined || value === "") return [];
      return [`${match[1]}${JSON.stringify(match[2])}: ${formatSeedValue(value)},`];
    });
    for (const key of ["name", "kind", "categories", "color", "description"]) {
      const value = values[key];
      if (seen.has(key) || value === null || value === undefined || value === "") continue;
      if (key === "categories" && (value as string[]).length === 0) continue;
      header.push(`${keyIndent}${JSON.stringify(key)}: ${formatSeedValue(value)},`);
    }
  }

  // --- filmy: párování řádků seedu s položkami v databázi ---
  const seed = filmTexts.map((text) => {
    const body = text.trim().replace(/,\s*$/, "");
    let obj: Record<string, unknown> | null = null;
    try { obj = JSON.parse(body); } catch { obj = null; }
    return { body, obj };
  });
  const items = [...universe.items].sort((a, b) => a.release_order - b.release_order);
  const seedToItem = new Array<number>(seed.length).fill(-1);
  const itemToSeed = new Map<number, number>();
  const pair = (s: number, i: number) => { seedToItem[s] = i; itemToSeed.set(i, s); };

  // 1. přesné TMDB ID, 2. název + rok, 3. zbylé položky ze seedu podle roku (název v TMDB se liší)
  items.forEach((item, i) => {
    const s = seed.findIndex((line, k) => seedToItem[k] < 0 && typeof line.obj?.tmdb === "number" && line.obj.tmdb === item.tmdb_id);
    if (s >= 0) pair(s, i);
  });
  items.forEach((item, i) => {
    if (itemToSeed.has(i)) return;
    const s = seed.findIndex((line, k) => seedToItem[k] < 0 && seedMatches(line.obj, item));
    if (s >= 0) pair(s, i);
  });
  items.forEach((item, i) => {
    if (itemToSeed.has(i) || item.source !== "seed") return;
    const year = yearOf(item.release_date);
    const candidates = seed.map((line, k) => ({ line, k }))
      .filter(({ line, k }) => seedToItem[k] < 0 && line.obj && typeof line.obj.tmdb !== "number" && line.obj.year === year);
    if (candidates.length === 1) pair(candidates[0].k, i);
  });

  // Obal: jen u kolekce upravené v aplikaci, a jen když se liší od výchozího (první povinný vydaný film)
  let coverFor: (item: SyncItem, obj: Record<string, unknown> | null) => boolean | null = () => null;
  if (universe.source === "app" && universe.cover_tmdb_id !== null) {
    const defaultCover = (items.find((i) => !i.is_optional && !i.is_upcoming) ?? items.find((i) => !i.is_upcoming))?.tmdb_id ?? null;
    const custom = universe.cover_tmdb_id !== null && universe.cover_tmdb_id !== defaultCover;
    coverFor = (item, obj) => item.tmdb_id === universe.cover_tmdb_id ? (custom || obj?.cover === true) : false;
  }

  const removed = (k: number) => seedToItem[k] < 0 && removals.some((r) => seedMatches(seed[k].obj, r));
  const out: string[] = [];
  let cursor = 0;
  const flushUntil = (limit: number) => {
    for (; cursor < limit; cursor++) {
      if (seedToItem[cursor] < 0 && !removed(cursor)) out.push(seed[cursor].body);   // film bez položky (ještě neimportovaný, nenalezený…)
    }
  };
  items.forEach((item, i) => {
    const s = itemToSeed.get(i);
    if (s !== undefined) {
      flushUntil(s);
      cursor = Math.max(cursor, s + 1);
      const line = seed[s];
      const cover = coverFor(item, line.obj);
      const unchanged = !line.obj || (item.source === "seed" && (cover === null || cover === (line.obj.cover === true)));
      out.push(unchanged ? line.body : formatSeedObject(mergeSeedFilm(line.obj, item, cover)));
    } else if (item.source !== "seed") {
      out.push(formatSeedObject(mergeSeedFilm(null, item, coverFor(item, null))));
    }
  });
  flushUntil(seed.length);

  const films = out.map((body, i) => `${filmIndent}${body}${i < out.length - 1 ? "," : ""}`);
  const filmsOpen = closeLine === filmsLine ? block[filmsLine].replace(/\[\s*\].*$/, "[") : block[filmsLine];
  return [block[0], ...header, filmsOpen, ...films, closeText, ...block.slice(closeLine + 1)];
}

/** Blok nové kolekce (vytvořené v aplikaci). */
function newBlock(universe: SyncUniverse, last: boolean): string[] {
  const items = [...universe.items].sort((a, b) => a.release_order - b.release_order);
  const defaultCover = (items.find((i) => !i.is_optional && !i.is_upcoming) ?? items.find((i) => !i.is_upcoming))?.tmdb_id ?? null;
  const custom = universe.cover_tmdb_id !== null && universe.cover_tmdb_id !== defaultCover;
  return [
    "    {",
    `      "slug": ${JSON.stringify(universe.slug)},`,
    `      "name": ${JSON.stringify(universe.name)},`,
    `      "kind": ${JSON.stringify(universe.kind || "series")},`,
    ...(universe.categories.length > 0 ? [`      "categories": ${formatSeedValue(universe.categories)},`] : []),
    ...(universe.color ? [`      "color": ${JSON.stringify(universe.color)},`] : []),
    ...(universe.description ? [`      "description": ${JSON.stringify(universe.description)},`] : []),
    `      "films": [`,
    ...items.map((item, i) => `        ${formatSeedObject(mergeSeedFilm(null, item, custom && item.tmdb_id === universe.cover_tmdb_id ? true : null))}${i < items.length - 1 ? "," : ""}`),
    "      ]",
    last ? "    }" : "    },",
  ];
}

/**
 * Propíše změny z aplikace do textu seedu. Čistá funkce – testuje se bez databáze.
 * Vrací nový text a slugy změněných / nových / smazaných kolekcí.
 */
export function patchSeed(text: string, plan: SyncPlan): { text: string; changed: string[]; added: string[]; removed: string[] } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let lines = text.replace(/\r\n/g, "\n").split("\n");
  const seed = JSON.parse(text) as { universes: SeedUniverse[] };
  const inSeed = new Set(seed.universes.map((u) => u.slug));
  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];

  // 1. Smazané kolekce – celý blok pryč (a čárka za předchozím, pokud byl poslední)
  for (const slug of plan.removedUniverses) {
    const block = findBlock(lines, slug);
    if (!block) continue;
    const wasLast = !/,\s*$/.test(lines[block.end]);
    lines.splice(block.start, block.end - block.start + 1);
    if (wasLast) {
      let previous = block.start - 1;
      while (previous >= 0 && lines[previous].trim() === "") previous--;
      if (previous >= 0 && /^\s*\},\s*$/.test(lines[previous])) lines[previous] = lines[previous].replace(/,\s*$/, "");
    }
    removed.push(slug);
  }

  // 2. Upravené kolekce, které v seedu jsou
  for (const universe of plan.universes) {
    if (!inSeed.has(universe.slug)) continue;
    const block = findBlock(lines, universe.slug);
    if (!block) continue;
    const before = lines.slice(block.start, block.end + 1);
    const after = rebuildBlock(before, universe, plan.removals.get(universe.slug) ?? []);
    if (after.join("\n") !== before.join("\n")) {
      lines = [...lines.slice(0, block.start), ...after, ...lines.slice(block.end + 1)];
      changed.push(universe.slug);
    }
  }

  // 3. Nové kolekce → na konec pole "universes" (před "  ]" a závěrečnou "}")
  const fresh = plan.universes.filter((u) => !inSeed.has(u.slug) && u.items.length > 0);
  if (fresh.length > 0) {
    let end = lines.length - 1;
    while (end >= 0 && lines[end].trim() === "") end--;              // závěrečná "}"
    let close = end - 1;
    while (close >= 0 && lines[close].trim() === "") close--;        // "  ]" pole universes
    if (end >= 0 && lines[end].trim() === "}" && close >= 0 && /^\s*\]\s*$/.test(lines[close])) {
      let last = close - 1;
      while (last >= 0 && lines[last].trim() === "") last--;
      if (last >= 0 && /\}\s*$/.test(lines[last])) lines[last] = lines[last].replace(/\s*$/, ",");
      const blocks = fresh.flatMap((u, i) => newBlock(u, i === fresh.length - 1));
      lines.splice(close, 0, ...blocks);
      added.push(...fresh.map((u) => u.slug));
    }
  }

  const result = lines.join("\n");
  JSON.parse(result);              // pojistka: upravený seed musí být platný JSON
  return { text: result.replace(/\n/g, eol), changed, added, removed };
}

async function handleSeedSync(request: Request): Promise<Response> {
  if (request.headers.get("x-admin-key") !== requireEnv("MMD_ADMIN_KEY")) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  const text = await request.text();
  let seed: { universes: SeedUniverse[] };
  try {
    seed = JSON.parse(text);
    if (!Array.isArray(seed.universes)) throw new Error();
  } catch {
    return json({ error: "Body must be valid supabase/seed/universes.json (check commas and brackets)" }, 400);
  }
  const inSeed = new Set(seed.universes.map((u) => u.slug));
  const db = createAdminClient();

  // Co se v aplikaci změnilo: upravené kolekce, položky mimo seed, odebrané filmy / kolekce
  const [appUniverses, appItems, removalRows] = await Promise.all([
    db.from("universes").select("id, slug").eq("source", "app"),
    db.from("universe_items").select("universe_id").neq("source", "seed"),
    db.from("seed_removals").select("universe_slug, tmdb_id"),
  ]);
  for (const r of [appUniverses, appItems, removalRows]) if (r.error) throw new Error(r.error.message);

  const removalSlugs = [...new Set((removalRows.data ?? []).map((r) => r.universe_slug))];
  const { data: removalUniverses, error: ruError } = removalSlugs.length
    ? await db.from("universes").select("id, slug").in("slug", removalSlugs)
    : { data: [], error: null };
  if (ruError) throw new Error(ruError.message);
  const existingSlugs = new Set((removalUniverses ?? []).map((u) => u.slug));

  const ids = [...new Set([
    ...(appUniverses.data ?? []).map((u) => u.id),
    ...(appItems.data ?? []).map((i) => i.universe_id),
    ...(removalUniverses ?? []).map((u) => u.id),
  ])];

  const universes: SyncUniverse[] = [];
  if (ids.length > 0) {
    const { data, error } = await db
      .from("universes")
      .select("id, slug, name, kind, color, description, cover_tmdb_id, source, " +
        "categories:universe_categories(category:categories(slug)), " +
        "items:universe_items(tmdb_id, release_order, story_order, group_label, is_optional, is_upcoming, franchise, label, note, source, " +
        "film:films(title, original_title, release_date))")
      .in("id", ids);
    if (error) throw new Error(`universes: ${error.message}`);
    // deno-lint-ignore no-explicit-any
    for (const u of (data ?? []) as any[]) {
      universes.push({
        slug: u.slug, name: u.name, kind: u.kind, color: u.color, description: u.description,
        cover_tmdb_id: u.cover_tmdb_id, source: u.source,
        // deno-lint-ignore no-explicit-any
        categories: (u.categories ?? []).map((c: any) => c.category?.slug).filter(Boolean).sort(),
        // deno-lint-ignore no-explicit-any
        items: (u.items ?? []).map((i: any) => ({
          tmdb_id: i.tmdb_id, title: i.film?.title ?? `TMDB ${i.tmdb_id}`, original_title: i.film?.original_title ?? null,
          release_date: i.film?.release_date ?? null, release_order: i.release_order, story_order: i.story_order,
          group_label: i.group_label, is_optional: i.is_optional, is_upcoming: i.is_upcoming, franchise: i.franchise,
          label: i.label, note: i.note, source: i.source,
        })),
      });
    }
  }
  // Pořadí kategorií ze seedu nechat (jsou-li stejné), ať se řádek zbytečně nemění
  for (const u of universes) {
    const own = seed.universes.find((s) => s.slug === u.slug)?.categories;
    if (own && [...own].sort().join() === u.categories.join()) u.categories = [...own];
  }

  // Odebrané filmy – údaje z tabulky films, podle kterých se najde řádek v seedu
  const removedIds = [...new Set((removalRows.data ?? []).map((r) => r.tmdb_id).filter((id): id is number => id !== null))];
  const { data: removedFilms, error: rfError } = removedIds.length
    ? await db.from("films").select("tmdb_id, title, original_title, release_date").in("tmdb_id", removedIds)
    : { data: [], error: null };
  if (rfError) throw new Error(rfError.message);
  const filmById = new Map((removedFilms ?? []).map((f) => [f.tmdb_id, f]));
  const removals = new Map<string, SyncRemoval[]>();
  for (const r of removalRows.data ?? []) {
    if (r.tmdb_id === null) continue;
    const film = filmById.get(r.tmdb_id);
    const list = removals.get(r.universe_slug) ?? [];
    list.push({ tmdb_id: r.tmdb_id, title: film?.title ?? null, original_title: film?.original_title ?? null, release_date: film?.release_date ?? null });
    removals.set(r.universe_slug, list);
  }
  const removedUniverses = [...new Set((removalRows.data ?? [])
    .filter((r) => r.tmdb_id === null && !existingSlugs.has(r.universe_slug) && inSeed.has(r.universe_slug))
    .map((r) => r.universe_slug))];

  // Nové kolekce bez filmů a staré kolekce mimo seed beze změn se nepropisují
  const plan: SyncPlan = {
    universes: universes.filter((u) => inSeed.has(u.slug) || u.source === "app" || u.items.some((i) => i.source !== "seed")),
    removals,
    removedUniverses,
  };
  const result = patchSeed(text, plan);
  return new Response(result.text, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Seed-Changed": String(result.changed.length),
      "X-Seed-Added": String(result.added.length),
      "X-Seed-Removed": String(result.removed.length),
      "X-Seed-Slugs": [...result.changed, ...result.added.map((s) => `+${s}`), ...result.removed.map((s) => `-${s}`)].join(", "),
    },
  });
}

// ---------------------------------------------------------------------
// Vstupní bod
// ---------------------------------------------------------------------

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const url = new URL(request.url);
  const action = url.searchParams.get("action");

  try {
    switch (action) {
      case "import":
        return await handleImport(request, url);
      case "seed-sync":
        return await handleSeedSync(request);
      case "translate":
        return await handleTranslate(request, url);
      case "film-trailer":
        return await handleFilmTrailer(url);
      case "film-details":
        return await handleFilmDetails(url);
      case "refresh":
        return await handleRefresh(request);
      case "fill":
        return await handleFill(request);
      default:
        return json({ error: `Unknown action: ${action}` }, 400);
    }
  } catch (error) {
    console.error(error);
    return json({ error: String(error) }, 500);
  }
});
