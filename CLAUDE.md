# Pravidla práce na My Movie Diary

Trvalá pravidla pro práci v tomhle repozitáři. Aktuální stav a další krok jsou v [`HANDOFF.md`](HANDOFF.md),
plán a rozhodnutí v [`docs/decisions.md`](docs/decisions.md).

## Jazyk
- S vlastníkem komunikuj **česky**, gramaticky správně.
- **Dokumentace a komentáře v kódu česky**, smysluplné názvy proměnných a funkcí anglicky.
- **Texty rozhraní anglicky** v `web/js/i18n/en.js` + překlady do `cs`, `de`, `es`, `uk` (každý nový text
  ve všech pěti; v ukrajinštině rovný apostrof `'`). **Admin panel je jen anglicky** – klíče `admin*` jen v `en.js`.
- Názvy a popisy kolekcí v dalších jazycích: `web/js/i18n/catalog.<jazyk>.json`
  (zápis `json.dumps(indent=4, ensure_ascii=False)` + nový řádek na konci).

## Bezpečnost (repozitář je veřejný)
- Nikdy necommituj hesla, klíče ani tokeny: TMDB token, secret / service klíč Supabase, heslo databáze,
  hesla účtů, `MMD_ADMIN_KEY`, heslo aplikace Gmailu, secret key Turnstile. Patří jen do Supabase
  (Edge Functions → Secrets). Veřejné smí být jen publishable key Supabase a site key Turnstile.
- Do dokumentace nepiš skutečná jména ani e-maily uživatelů a kamarádů – použij zástupný text.
- Skripty `scripts/add-pack.sh`, `import.sh`, `sync-seed.sh`, `translate.sh` potřebují `MMD_ADMIN_KEY` –
  spouští je **vlastník**, ne ty. Migrace a nasazení Edge Functions dělá vlastník ručně v Supabase.

## Kód
- Vanilla JS (ES moduly), **bez build kroku a bez npm závislostí webu**. Logika odděleně od vykreslování:
  data a výpočty v `web/js/*.js`, obrazovky v `web/js/views/*.js`.
- Databáze se mění **jen migracemi** v `supabase/migrations/` (`YYYYMMDDHHMMSS_nazev.sql`), opakovatelně
  spustitelnými (`if not exists`, `create or replace`, `drop policy if exists`). Funkce `security definer`
  vždy s `set search_path = ''`; na konci `notify pgrst, 'reload schema';`.
- Edge Functions v TypeScriptu (Deno), Verify JWT vypnuté – autorizace uvnitř funkce.
- Web musí fungovat i **před** spuštěním nové migrace, kde to jde (např. `select("*")` místo nových sloupců).
- Rozložení 320–1280 px, světlý i tmavý režim.

## Kontroly před předáním
- `node --test` – všechny testy projdou (nové funkce dostanou testy v `tests/`, popis v `tests/README.md`).
  Moduly, které importují Supabase, se v testech načítají přes `web()` ze `tests/setup.mjs` (dynamický import).
- Nepoužité proměnné a importy:
  `npx --yes -p typescript tsc --allowJs --checkJs --noEmit --noUnusedLocals --target ES2022 --module ESNext --moduleResolution Bundler --lib ES2023,DOM --skipLibCheck web/js/app.js web/js/views/*.js web/js/*.js`
  (zajímají jen chyby TS6133, TS6192, TS2305, TS2724, TS2304, TS2448, TS2454 mimo `vendor`).
- `node --check` na změněné soubory; u Edge Functions kontrola typů (jedna stará chyba v `seed-sync` je známá).
- Vizuální kontrola nové obrazovky (Playwright / prohlížeč) na telefonu i počítači.

## Verze a vydání
- Formát a výjimky verzí: `docs/decisions.md`, oddíl *Verzování*. Každá fáze = nová verze.
- Při vydání: `APP_VERSION` v `web/js/config.js`, nová `VERSION` cache v `web/sw.js` (+ nové soubory do jeho
  seznamu), záznam v `CHANGELOG.md` (anglicky, pro uživatele), `README.md`, fáze v `docs/decisions.md`
  (řádek v tabulce plánu, oddíl fáze a „Rozhodnutí ve fázi“), `docs/data-model.md`, krok v `docs/setup.md`,
  `tests/README.md`.
- **Pořadí vydání:** 1. migrace (SQL Editor) → 2. Edge Functions → 3. balíčky / import → 4. commit, push a tag
  `vX.Y.Z`. Web se nasadí do minuty po pushi, databáze a funkce musí být připravené dřív.
- U každého vydání napiš vlastníkovi krátký postup: migrace, Edge Functions (i když žádné), skripty, git příkazy.
- Commit a push jen na pokyn vlastníka. Seed `supabase/seed/universes.json` mění hlavně skripty – ručně ho
  neupravuj, obsahové změny dělej balíčky v `supabase/packs/`.
