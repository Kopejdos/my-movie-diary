# HANDOFF – kde projekt stojí a co dál

Předávací soubor pro další práci (Claude Code nebo nový chat). Popisuje **aktuální stav a další krok** –
průběžně se přepisuje. Trvalá pravidla práce jsou v [`CLAUDE.md`](CLAUDE.md), celý plán a všechna
rozhodnutí v [`docs/decisions.md`](docs/decisions.md).

> Repozitář je **veřejný** – sem ani nikam jinam do repozitáře nepatří hesla, klíče, tokeny ani osobní
> údaje (e-maily, jména uživatelů). Tajné hodnoty jsou jen v Supabase (Edge Functions → Secrets)
> a u vlastníka.

Stav k **24. 12. 2026**.

---

## Co je My Movie Diary

Web na sledování filmů po kolekcích (série, režiséři, studia, žánrové výběry, cesty). Každé zhlédnutí se
zapisuje s datem, kolekce ukazují postup, je tu watchlist, hodnocení, seznamy, přátelé, požadavky na
filmy, úrovně a achievementy, pět jazyků a admin panel pro tým agentů.

- **Web:** https://kopejdos.github.io/my-movie-diary/ (GitHub Pages, nasazuje se samo po pushi do `web/`)
- **Technika:** vanilla JS (ES moduly, bez build kroku), Supabase (PostgreSQL + RLS, Auth, Edge Functions
  `tmdb`, `admin`, `requests`, `account`, `login`), data o filmech z TMDB přes Edge Function.
- **Velikost:** 428 kolekcí, ~4 160 různých filmů v kolekcích + filmy mimo kolekce z požadavků.

## Aktuální verze: V4.4.6.1 (nasazená)

Poslední hotové věci:
- **V4.4.6** – okno s detailem filmu (klik na plakát / název: popis, kolekce, trailer na YouTube, TMDB),
  české filmy česky (původní název v původním jazyce), admin tým s vlastníkem, deník správců (záložka
  Activity), návod pro správce `docs/admin-guide.md`, přesnější import (přesný název ±1 rok), operace `fix`
  v balíčcích, `addFilms` do správné skupiny podle roku.
- **V4.4.6.1** – správci se v rozhraní jmenují **agenti** (`Agent_A` = vlastník, `Agent_F`); vyhrazená
  slova v nickách (admin, agent, staff…) smí jen agent, urážky nikdo.

Tým: vlastník (balíčky, import, migrace, nasazení) + agent, který přidává kolekce režisérů a filmy přes
admin panel. Změny z admin panelu se při dalším importu propíšou do seedu (`scripts/sync-seed.sh`).

## Další krok: V4.4.6.2 – E-maily v jazyce uživatele (malá oprava)

Ověřovací e-mail chodí jen anglicky, i když má uživatel web česky. Postup (podrobně v `docs/decisions.md`,
oddíl V4.4.6.2):
1. `web/js/auth.js` – `signUp` uloží `lang` do `options.data`; při změně jazyka v Settings
   `supabase.auth.updateUser({ data: { lang } })` (jen přihlášený uživatel).
2. `supabase/email-templates/` – šablony (potvrzení registrace, obnova hesla, změna e-mailu) s větvemi
   podle `{{ .Data.lang }}` pro cs, de, es, uk a angličtinou ve větvi `else`; vlastník je vloží do Supabase
   (Authentication → Email Templates). Ověřit, jestli podmínky umí i předmět.
3. Krok do `docs/setup.md`, záznam do `CHANGELOG.md`, verze V4.4.6.2.

## Potom: V4.5 – Stránka filmu

Podrobný plán je v `docs/decisions.md`, oddíl **„V4.4.6.2–V5.0 – stránka filmu, samostatné filmy, hledání, oblíbené, vzhledy, nové jméno“**.
Shrnutí:

- Adresa `#/film/<tmdb_id>`; okno detailu z V4.4.6 (`web/js/views/film-detail.js`) zůstane jako rychlý
  náhled s odkazem na celou stránku.
- Na stránce: záběr z filmu, plakát, název (přeložený + původní), rok, délka, žánry, země, režie;
  **můj film** (zhlédnutí s daty, +1 / −1, *Seen before*, watchlist, hodnocení, průměr MMD); popis v jazyce
  aplikace, trailer, **herci a štáb**; dole **kolekce, ve kterých film je**.
- Hledání vede na stránku filmu; odkazy na film z kolekcí, watchlistu, Coming soon, profilu a seznamů.
- Inspirace rozložením ČSFD, ale data **jen z TMDB** (texty, hodnocení a fotky z ČSFD nepřebírat).

Co už existuje a dá se použít:
- `films` (popis EN, trailer, původní jazyk), `film_translations` (názvy a popisy v jazycích),
  `watches` (víc zhlédnutí s daty, `seen_before`), `watchlist`, `ratings` + `film_rating_stats()`.
- `web/js/film-detail-data.js` – čistá logika detailu (trailer, popis, kolekce filmu); `collectionsOf()`.
- Edge Function `tmdb`, akce `film-trailer` – vzor pro líné dotažení dat při prvním otevření
  (stejně se dají dotáhnout a uložit `credits`).
- Hledání už filmy mimo kolekce zná (`otherFilms`, štítek *Other movie*, od V3.5.1).

Pravděpodobně bude potřeba:
1. migrace – herci a štáb (tabulka nebo `jsonb` u filmu), žánry a země filmu, případně jejich překlady;
2. Edge Function `tmdb` – akce na dotažení `credits` / žánrů a uložení (jako `film-trailer`), import
   a admin panel je můžou plnit rovnou (`append_to_response`);
3. `web/js/film-page-data.js` (logika) + `web/js/views/film.js` (stránka), trasa v `app.js`;
4. texty v pěti jazycích (`web/js/i18n/*.js`), CSS (320–1280 px, světlý i tmavý režim), testy v `tests/`;
5. dokumentace: `decisions.md` (fáze 48), `CHANGELOG.md`, `README.md`, `docs/data-model.md`,
   `docs/setup.md` (krok vydání), `tests/README.md`; verze `V4.5` v `web/js/config.js`, nová verze
   cache v `web/sw.js` (a nové soubory do jeho seznamu).

## Plán po V4.5

| Verze | Obsah |
|---|---|
| V4.6 | Samostatné filmy (film nemusí být v kolekci) + **automatické řazení**: nový film se sám přidá do kolekce svého režiséra; u herců (hlavní role) a studií jako návrh pro agenty s jedním kliknutím. Typ kolekce **Actors**. První vlna samostatných filmů z čekajících požadavků. |
| V4.7 | Lepší hledání – překlepy a podobné názvy (v prohlížeči), hledání v popisech filmů (fulltext na serveru) |
| V4.8 | Favorites (filmy i kolekce, veřejný profil a přátelé) + **Naskoč zpět** podle bodování (oblíbený film 4, oblíbená kolekce 2, čas od posledního zhlédnutí 1 bod za půl roku až 11, počet zhlédnutí 3–0, hranice 11) |
| V4.9 | Vzhledy Simple / Theater / Party (+ Modern, Paper), každý světlý i tmavý, jen vizuálně; výchozí Modern tmavý; automatické kontroly kontrastu |
| V4.10 | Dýško – externí odkaz (Ko-fi / Buy Me a Coffee / GitHub Sponsors), nic neodemyká, žádné platby na webu |
| V4.11 | Optimalizace před seriály – výkon s velkým katalogem, katalog v mezipaměti prohlížeče |
| V4.12 | Wrapped – poprvé za rok 2027, vydat nejpozději v prosinci 2027 |
| V5.0 | Nové univerzální jméno a jedna vlastní doména, přejmenování všude |
| V5.x | Seriály |
| V6 (nápad) | Knihy – jiný zdroj dat než TMDB |

Podněty od uživatelů, které se do plánu promítly: film mimo kolekci nemá kde být, chybí menší / nezávislé
filmy, kolekce podle herců, časem seriály a knihy.

## Rozhodnuto a zavrženo (stručně)

- Trailer jen **odkazem na YouTube**, ne přehrávačem na webu (žádný cizí iframe a cookies).
- **Žánrové výběry, série a cesty zůstávají ruční** – automaticky se plní jen kolekce osob a studií.
- **Dýško nic neodemyká** – ani funkce, ani vzhled, ani odznak.
- **Jedna doména pro všechno**, ne zvlášť pro filmy / seriály / knihy; přejmenování až před seriály.
- **Seriály před knihami.**
- **AI hledání odloženo** (každý dotaz stojí peníze) – místo něj překlepy a hledání v popisech (V4.7).
- **Žádný vzhled podle oblíbené série** (ochranné známky) a **žádné odemykání vzhledů** – úrovní ani dýškem.
- **Naskoč zpět nebere hodnocení** – jen oblíbené, čas a počet zhlédnutí.
- Data **jen z TMDB**, nic se nestahuje z ČSFD ani jiných webů.

## Známé drobnosti

- `npx tsc` na `supabase/functions/tmdb/index.ts` hlásí jednu starou chybu typu v akci `seed-sync`
  (`unknown[]` → `string[]`) – je tam od dřívějších verzí, funkčnost neovlivňuje.
- `web/js/legal.js` není v seznamu souborů service workeru (offline se nenačte stránka s podmínkami).
- Edge Functions se nasazují ručně v Supabase (Deploy a new function → Via Editor), **Verify JWT vypnuté**
  u všech; migrace se spouštějí ručně v SQL Editoru.

## Jak začít v Claude Code

1. Přečti `CLAUDE.md`, tenhle soubor a v `docs/decisions.md` oddíly *Plán fází* a *V4.4.6.2–V5.0*.
2. Spusť `node --test` – výchozí stav musí projít (V4.4.6.1: 94 testů, 0 chyb).
3. Začni V4.4.6.2 (malá oprava). Pak u V4.5 shrň, jak ji chápeš, navrhni datový model a pořadí kroků
   a počkej na schválení vlastníka.
