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
- **Velikost:** po V4.12.1 asi 440 kolekcí a ~4 455 filmů (i s filmy mimo kolekce); V4.12.2 je na pozadí doplňuje na 16 000.

## Aktuální verze: V4.12.2 (vydaná, doplňování běží)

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
- **V4.7** – hledání: překlepy (`similarNames`), slova v popisech (`search_descriptions` v databázi), krátká slova jen
  od začátku slov.
- **V4.8** – oblíbené filmy a kolekce (`web/js/favorites.js`, stránka `#/favorites`, funkce `user_favorites`) a řada
  Naskoč zpět na přehledu (bodování `web/js/jump-back.js`).
- **V4.9** – vzhledy Simple, Theater a Party (`web/css/themes.css`), výchozí tmavý režim, test kontrastu
  `tests/styles.test.mjs`. Vlastník je na webu schválil beze změn.
- **V4.9.1** – šest dalších barev a vlastní barva (paleta v `web/js/views/appearance.js`, výpočty `web/js/colors.js`).
- **V4.10** – uložené údaje se samy obnovují z TMDB po 40 dnech (chystané po 7): `pg_cron` v databázi každou hodinu volá
  akci `refresh` funkce `tmdb`; stav ukazuje admin panel (`web/js/views/admin-refresh.js`). Vyžadují to podmínky TMDB.
- **V4.11** – katalog uložený v prohlížeči (`web/js/catalog-store.js`, funkce `catalog_sync` stáhne jen změny), soubory webu
  z mezipaměti s kontrolou čísla sestavení (`web/sw.js`, vkládá ho nasazení; ze zdrojáků je „dev“ = vždy ze sítě).
- **V4.12.1** – kategorie Romance, 9 nových kolekcí a širší Vánoce (balíček `supabase/packs/v4.12.1-christmas-romance-drama.json`,
  každý film s číslem TMDB).
- **V4.12.2** – hromadné doplnění z TMDB: `pg_cron` každých 10 minut volá akci `fill` funkce `tmdb` (20 filmů), stav a fronta
  jsou v tabulkách `catalog_fill*`, ovládání v admin panelu (`web/js/views/admin-fill.js`). Cíl nastavil vlastník na 16 000;
  strop platí jen pro hromadné doplnění, chystané filmy se přidávají dál (migrace `20261231110000_catalog_fill_upcoming.sql`).

Tým: vlastník (balíčky, import, migrace, nasazení) + agent, který přidává kolekce režisérů a filmy přes
admin panel. Změny z admin panelu se při dalším importu propíšou do seedu (`scripts/sync-seed.sh`).

## Další krok: V4.12.3 – co nejvíc kolekcí z doplněných filmů

Začít, až doplňování doběhne (stav v admin panelu). Rozdělení na části je v `docs/decisions.md`, oddíl *V4.12.x*. U návodů vlastníkovi občas přihodit
nápad na nové jméno (V5.0).

Podrobný plán je v `docs/decisions.md`, oddíl **„V4.4.6.2–V5.0 – stránka filmu, samostatné filmy, hledání,
oblíbené, vzhledy, nové jméno“**. Před programováním navrhnout postup a počkat na schválení vlastníka.

## Plán od V4.12.3

| Verze | Obsah |
|---|---|
| V4.12.3 | Co nejvíc nových kolekcí z doplněných filmů: série, herci, sezónní výběry, projít studia |
| V5.0 | Nové univerzální jméno a jedna vlastní doména, přejmenování všude |
| V5.x | Seriály, potom Yearbook (rok v kostce, poprvé 10. 1. 2028 za rok 2027) |
| V6 (nápad) | Knihy – jiný zdroj dat než TMDB |

Podněty od uživatelů, které se do plánu promítly: film mimo kolekci nemá kde být, chybí menší / nezávislé
filmy, kolekce podle herců, časem seriály a knihy.

## Rozhodnuto a zavrženo (stručně)

- Trailer jen **odkazem na YouTube**, ne přehrávačem na webu (žádný cizí iframe a cookies).
- **Žánrové výběry, série a cesty zůstávají ruční** – automaticky se plní jen kolekce osob a studií.
- **Jedna doména pro všechno**, ne zvlášť pro filmy / seriály / knihy; přejmenování až před seriály.
- **Seriály před knihami.**
- **AI hledání odloženo** (každý dotaz stojí peníze) – místo něj překlepy a hledání v popisech (V4.7).
- **Žádný vzhled podle oblíbené série** (ochranné známky) a **žádné odemykání vzhledů** úrovní.
- **Naskoč zpět nebere hodnocení** – jen oblíbené, čas a počet zhlédnutí.
- Data **jen z TMDB**, nic se nestahuje z ČSFD ani jiných webů.

## Známé drobnosti

- `npx tsc` na `supabase/functions/tmdb/index.ts` hlásí jednu starou chybu typu v akci `seed-sync`
  (`unknown[]` → `string[]`) – je tam od dřívějších verzí, funkčnost neovlivňuje.
- Nový soubor ve `web/js` nebo `web/css` patří i do seznamu `SHELL` ve `web/sw.js` (hlídá to test).
- Edge Functions se nasazují ručně v Supabase (Deploy a new function → Via Editor), **Verify JWT vypnuté**
  u všech; migrace se spouštějí ručně v SQL Editoru.

## Jak začít v Claude Code

1. Přečti `CLAUDE.md`, tenhle soubor a v `docs/decisions.md` oddíly *Plán fází* a *V4.4.6.2–V5.0*.
2. Spusť `node --test` – výchozí stav musí projít (V4.12.2: 262 testů, 0 chyb).
3. U V4.12.3 shrň, jak ji chápeš, navrhni datový model a pořadí kroků
   a počkej na schválení vlastníka.
