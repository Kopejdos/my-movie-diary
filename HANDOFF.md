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

## Aktuální verze: V4.6 (hotová, čeká na vydání podle `docs/setup.md`, krok 37)

Poslední hotové věci:
- **V4.4.6** – okno s detailem filmu (klik na plakát / název: popis, kolekce, trailer na YouTube, TMDB),
  české filmy česky (původní název v původním jazyce), admin tým s vlastníkem, deník správců (záložka
  Activity), návod pro správce `docs/admin-guide.md`, přesnější import (přesný název ±1 rok), operace `fix`
  v balíčcích, `addFilms` do správné skupiny podle roku.
- **V4.4.6.1** – správci se v rozhraní jmenují **agenti** (`Agent_A` = vlastník, `Agent_F`); vyhrazená
  slova v nickách (admin, agent, staff…) smí jen agent, urážky nikdo.
- **V4.4.6.2** – e-maily (potvrzení registrace, obnova hesla, změna e-mailu) v jazyce uživatele: jazyk se ukládá
  k účtu (`web/js/account-language.js`), šablony a předměty jsou v `supabase/templates/`.
- **V4.4.6.3** – změna e-mailu v Settings (`web/js/views/email-change.js`): potvrzuje jen nová schránka, na starou
  přijde oznámení; účet z Googlu si s novou adresou nastaví i heslo.
- **V4.5** – stránka filmu `#/film/<tmdb_id>` (`web/js/views/film.js`, logika `web/js/film-page-data.js`): zhlédnutí
  s daty, hodnocení, popis, herci, štáb, kolekce; tabulka `film_details`, kterou plní akce `film-details` funkce `tmdb`.
- **V4.6** – automatické řazení nových filmů (`fileNewFilms` ve funkci `admin`, tabulky `collection_sources`
  a `collection_suggestions`, panel `web/js/views/admin-filing.js`), typ kolekce Actors, filmy bez kolekce v Coming soon.

Tým: vlastník (balíčky, import, migrace, nasazení) + agent, který přidává kolekce režisérů a filmy přes
admin panel. Změny z admin panelu se při dalším importu propíšou do seedu (`scripts/sync-seed.sh`).

## Další krok: V4.7 – Lepší hledání

Podrobný plán je v `docs/decisions.md`, oddíl **„V4.4.6.2–V5.0 – stránka filmu, samostatné filmy, hledání, oblíbené, vzhledy, nové jméno“**.
Před programováním navrhnout postup a počkat na schválení vlastníka.

Co už existuje: hledání v prohlížeči (`web/js/search.js`, `buildSearchIndex`), popisy v `films.overview`
a `film_translations.overview`, herci a štáb v `film_details` (zatím jen u otevřených a nově přidaných filmů).

## Plán od V4.7

| Verze | Obsah |
|---|---|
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
- Hlavička je na 320 px v češtině a němčině o pár pixelů širší než displej (viz *Drobnosti k dořešení* v decisions).
- Edge Functions se nasazují ručně v Supabase (Deploy a new function → Via Editor), **Verify JWT vypnuté**
  u všech; migrace se spouštějí ručně v SQL Editoru.

## Jak začít v Claude Code

1. Přečti `CLAUDE.md`, tenhle soubor a v `docs/decisions.md` oddíly *Plán fází* a *V4.4.6.2–V5.0*.
2. Spusť `node --test` – výchozí stav musí projít (V4.6: 188 testů, 0 chyb).
3. U V4.7 shrň, jak ji chápeš, navrhni datový model a pořadí kroků
   a počkej na schválení vlastníka.
