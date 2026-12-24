# Datový model

Návrh tabulek v Supabase (PostgreSQL). Skutečná struktura vzniká migracemi
v `supabase/migrations/` (fáze 1); tento dokument popisuje záměr a pravidla.

## Přehled

```
auth.users (Supabase)
    │ 1:1
    ▼
profiles ─────────────┐
    │ 1:N             │ 1:N
    ▼                 ▼
watches            watchlist
    │ N:1             │ N:1
    ▼                 ▼
films ◄──── universe_items ────► universes
        N:1                  N:1
```

- **Sdílená data** (univerza, filmy, jejich pořadí) jsou stejná pro všechny uživatele.
- **Osobní data** (zhlédnutí, watchlist, profil) patří vždy jednomu uživateli.

## Tabulky

### `profiles` – profil uživatele
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `uuid` PK | = `auth.users.id`, vzniká automaticky při registraci (trigger) |
| `username` | `text` unique | nickname, 3–24 znaků: písmena, číslice, `_`, `-`; unikátní i bez ohledu na velikost písmen |
| `is_admin` | `boolean` | správce (nastavuje se jen v SQL, uživatel si ho změnit nemůže; od V4.4.6 i vlastník v admin panelu) |
| `is_owner` | `boolean` | vlastník webu (V4.4.6) – jediný smí měnit roli správce a účty jiných správců; jen v SQL, vždy zároveň `is_admin` (check `profiles_owner_is_admin`) |
| `is_public` | `boolean` | veřejný profil (od V2.0); výchozí `false` = soukromý, mění ho jen uživatel sám |
| `created_at` | `timestamptz` | |

### `films` – cache údajů z TMDB
| Sloupec | Typ | Poznámka |
|---|---|---|
| `tmdb_id` | `integer` PK | ID filmu v TMDB |
| `title` | `text` | anglický název |
| `original_title` | `text` | původní název (Ghibli, Asterix…) |
| `original_language` | `text` | původní jazyk filmu z TMDB (`cs`, `ja`…, V4.4.6) – v tomhle jazyce web ukáže původní název, když TMDB nemá překlad názvu |
| `release_date` | `date` | |
| `runtime` | `integer` | délka v minutách (pro statistiky) |
| `poster_path` | `text` | cesta k plakátu na CDN TMDB (`/abc.jpg`) |
| `backdrop_path` | `text` | širokoúhlý záběr z filmu – banner v detailu univerza |
| `overview` | `text` | krátký popis (anglicky; detail filmu – V4.4.6) |
| `trailer_key` | `text` | klíč videa na YouTube (V4.4.6) – trailer v detailu filmu; plní import, admin panel a akce `film-trailer` |
| `trailer_checked_at` | `timestamptz` | kdy se trailer hledal (V4.4.6); `trailer_key = null` + datum = TMDB trailer nemá, znovu se zkusí po 30 dnech |
| `translated_at` | `timestamptz` | kdy se uložily překlady (V4.2.2); `null` = ještě ne → vezme ho akce `translate` |
| `updated_at` | `timestamptz` | kdy se naposledy obnovilo z TMDB |
| `refresh_checked_at` | `timestamptz` | poslední pokus o automatickou obnovu (V4.10); `null` = ještě neproběhla |
| `tmdb_missing_at` | `timestamptz` | od kdy film na TMDB není (V4.10); film se nemaže, ukáže se v admin panelu |

**Obnova z TMDB (V4.10):** plánovač `pg_cron` (úloha `tmdb-refresh`, každou hodinu) spustí `run_tmdb_refresh()`, ta přes
`pg_net` zavolá funkci `tmdb`, akci `refresh`. Co je na řadě, vrací `tmdb_refresh_due(p_limit)`: 40 dní od poslední obnovy,
chystané filmy po 7 dnech, nejstarší první, nejvýš 20 na jedno volání. Obnoví se `films`, `film_translations`
a `film_details`; `tmdb_refresh_copies(p_ids)` přepíše názvy a plakáty i ve `film_request_items` a `series_updates`
(filmy mimo katalog se tam obnovují zvlášť, stáří říká `refreshed_at`). Všechny tři funkce smí volat jen Edge Functions
a databáze.

**Hromadné doplnění (V4.12.2):** úloha `catalog-fill` (každých 10 minut) spustí `run_catalog_fill()`, ta zavolá funkci `tmdb`,
akci `fill`. Tabulky (bez pravidel RLS, přístup jen přes funkce):
- `catalog_fill` – jediný řádek se stavem: `running`, `target` (nejvýš 16 000; platí jen pro hromadné doplnění, chystané filmy pokračují i nad ním), časy, poslední dávka a chyba TMDB,
- `catalog_fill_sources` – co se hledá: pořadí (`priority`), nejvyšší počet (`quota`), další stránka; podmínky hledání jsou v kódu funkce,
- `catalog_fill_queue` – nalezené filmy: `waiting` / `added` / `skipped` (s důvodem) / `removed` (vyřadil agent, znovu se nepřidá).

Funkce pro `tmdb`: `catalog_fill_claim()` (smí se teď něco dělat a co), `catalog_fill_found`, `catalog_fill_next`, `catalog_fill_save`
(uloží výsledky a zařadí filmy do kolekcí s režimem `auto`). Pro admin panel: `catalog_fill_status`, `catalog_fill_control`,
`catalog_fill_remove`.

**Katalog v prohlížeči (V4.11):** `catalog_sync(p_lang, p_have)` dostane otisky dílů, které prohlížeč má, a vrátí
`{ changed: { díl: { hash, data } }, gone: [díl] }`. Díly: `collections`, `categories`, `texts`, `i0`–`i31` (položky podle
`universe_id`), `f0`–`f63` (filmy podle `tmdb_id`). Pořadí sloupců a počty dílů musí sedět s `web/js/catalog-store.js`;
při změně tvaru zvýšit `VERSION` v `web/js/catalog-db.js`. Smí ji volat kdokoli, vrací jen veřejná data.

Zapisuje do ní jen Edge Function `tmdb` (service role), web ji jen čte.

### `collection_sources` a `collection_suggestions` – automatické řazení (V4.6)
Čte a zapisuje je jen Edge Function `admin` (RLS bez pravidel).

- **`collection_sources`** – odkud se kolekce plní: `universe_id` (FK, cascade), `role` (`director` / `actor` / `studio`),
  `tmdb_id` (osoba, u studia společnost), `name`, `mode` (`auto` = přidat rovnou, `suggest` = jen navrhnout). Kolekce
  může mít víc zdrojů; unikátní `(universe_id, role, tmdb_id)`.
- **`collection_suggestions`** – navržené filmy: `universe_id`, `tmdb_id` (FK, cascade), `role`, `source_name`,
  `status` (`pending` / `added` / `dismissed`), `found_at`, `decided_at`; unikátní `(universe_id, tmdb_id)` – zahozený
  film se už nenavrhne ani nepřidá.
- **`films.filed_at`** – kdy se film zařadil; `null` = nový film ve frontě. Při migraci se dosavadní filmy označily za zařazené.

### `film_details` – údaje pro stránku filmu (V4.5)
Jeden řádek na film, stranou od `films`, aby se nestahoval s katalogem. Zapisuje jen Edge Function `tmdb`
(akce `film-details`) při prvním otevření stránky a od V4.6 funkce `admin` při přidání filmu; obnovuje se po 180 dnech, chystané filmy po 30. Čte každý.

| Sloupec | Typ | Popis |
|---|---|---|
| `tmdb_id` | `integer` PK | film (`films`, smaže se s ním) |
| `genres` | `integer[]` | čísla žánrů TMDB; názvy v `web/js/i18n` (`genre_28`…) |
| `countries` | `text[]` | kódy zemí; názvy překládá prohlížeč, zaniklé země mají texty `country_XC`… |
| `studios` | `jsonb` | `[{ id, name }]` – pro automatické řazení (V4.6) |
| `actors` | `jsonb` | `[{ id, name, character, photo }]`, nejvýš 30 v pořadí titulků |
| `crew` | `jsonb` | `[{ id, name, role }]`, role `director` / `writer` / `music` / `camera` |
| `fetched_at` | `timestamptz` | kdy se údaje stáhly |

### `film_translations` – přeložené názvy filmů (V4.2.2)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `tmdb_id` | `integer` FK → `films` (cascade) | PK spolu s `lang` |
| `lang` | `text` | `cs` / `de` / `es` / `uk` |
| `title` | `text` | název v jazyce; `null` = stejný jako anglický (web ukáže anglický) |
| `overview` | `text` | popis v jazyce – detail filmu (V4.4.6) |

- Plní ji Edge Function `tmdb` (import – překlady přijdou ve stejné odpovědi TMDB, `append_to_response=translations`;
  akce `translate` pro filmy bez překladu, volá ji `scripts/translate.sh`) a `admin` (přidání filmu).
  Španělština má přednost ze Španělska (jinak Mexiko), němčina z Německa.
- Číst smí kdokoli. Web si názvy bere funkcí **`film_titles(lang)`** – jeden objekt JSON `{ "603": "Matrix", … }`
  místo ~1 300 řádků.
- **Kolekce, kategorie, poznámky cest a obecné popisky** (Phase 1, Remake…) v databázi nejsou – jsou
  v souborech `web/js/i18n/catalog.<jazyk>.json` a verzují se s webem (`web/js/catalog-i18n.js`).
  Od V4.3.4 je názvy a popisy kolekcí můžou přepsat opravy v `universe_translations` (níže).

### `universe_translations` – opravy překladů kolekcí (V4.3.4)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `universe_id` | `bigint` FK → `universes` (cascade) | PK spolu s `lang` |
| `lang` | `text` | `cs` / `de` / `es` / `uk` |
| `name` | `text` | 1–80 znaků; `null` = název ze souboru (nebo anglický) |
| `description` | `text` | 1–400 znaků; `null` = popis ze souboru (nebo anglický) |
| `source` | `text` | `manual` (správce ho napsal nebo potvrdil „Keep ours“) / `tmdb` (převzatý z TMDB) |
| `updated_at` | `timestamptz` | |

- Web bere **opravu → soubor `catalog.<jazyk>.json` → angličtinu**, po jednotlivých polích. Opravy čte funkcí
  **`collection_texts(lang)`** – jeden objekt `{ slug: { name?, description? } }`.
- Číst smí kdokoli, zapisovat jen správce (`is_admin()`) – záložka *Translations* v admin panelu. Edge Function
  `admin` sem zapíše název a popis série z TMDB při založení kolekce ze série (`source = 'tmdb'`) a akcí
  `collection-names` vrací návrhy názvů pro kontrolu (nic neukládá).

### `universes` – univerza
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `bigint` PK | |
| `slug` | `text` unique | adresa v aplikaci, např. `mcu` → `#/universe/mcu` |
| `name` | `text` | „Marvel Cinematic Universe“ |
| `description` | `text` | |
| `color` | `text` | barva univerza `#rrggbb` (záře, karty, tlačítka) |
| `kind` | `text` | typ kolekce: `series` / `studio` / `genre` (žánrový výběr) / `path` (cesta, od V1.8) / `director` (režisér, od V4.3.5) / `actor` (herec, od V4.6) |
| `cover_tmdb_id` | `integer` FK → `films` | film, jehož plakát je na kartičce |
| `sort_order` | `integer` | pořadí na hlavní obrazovce |

### `categories` – kategorie (sekce přehledu)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `bigint` PK | |
| `slug` | `text` unique | `superhero`, `horror`… |
| `name` | `text` | „Sci-fi“, „Crime & Thriller“ (od V3.1.5: Superhero, Sci-fi, Fantasy, Animation, Family, Action & Adventure, Comedy, Drama, Crime & Thriller, War, Horror; od V4.3.2 i Western, od V4.3.7 Anime a Czech & Slovak) |
| `color` | `text` | barva filtru `#rrggbb` |
| `sort_order` | `integer` | pořadí ve filtru |

### `universe_categories` – kolekce v kategoriích (M:N)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `universe_id` | `bigint` FK → `universes` | PK spolu s `category_id` |
| `category_id` | `bigint` FK → `categories` | |

### Seen before (V3.6.1)
- **`watches.seen_before`** (boolean, výchozí false) – film viděný dřív, datum neznámé; `watched_on` = den zápisu.
  Počítá se do filmů a kolekcí, ne do časových statistik.
- **`my_film_counts.last_watched_on`** – jen z datovaných zhlédnutí (null = film je jen „Seen before“).
- `public_profile` posílá u zhlédnutí i `seen_before`.

### Vlastní seznamy (V3.5.3)
- **`lists`** – `id`, `user_id` (FK → `profiles`, cascade, výchozí `auth.uid()`), `title` (1–80 znaků), `description`
  (≤ 500), `visibility` (`private` / `friends` / `public`), `view_count`, `created_at`, `updated_at`.
  Zapisovat jde jen `title`, `description`, `visibility` (počítadlo mění jen `register_list_view`).
- **`list_items`** – `list_id` (cascade), `tmdb_id` (FK → `films`), `position` (bez pozice = na konec),
  `note` (≤ 300), `added_at`; PK `(list_id, tmdb_id)`.
- **`list_categories`** – `list_id`, `category_id`; nejvýš 3 na seznam (trigger).
- **`list_views`** – `list_id`, `viewer_key` (`u:<uuid>` / `a:<id prohlížeče>`), `viewed_on` (den návštěvy – viz
  V4.1.3; do V4.1.2 měl přihlášený pevné datum); RLS bez pravidel.
- Viditelnost hlídá `can_view_list(owner, visibility)` (veřejný, vlastní, přítel u `friends`, správce).
- Funkce pro web: `list_info(id)` (údaje + přezdívka autora + kategorie), `user_lists(username)` (seznamy,
  které smím vidět, s počtem filmů a 4 plakáty), `my_lists_for_film(tmdb_id)`, `register_list_view(id, anon_id)`.
- Triggery: zakázaná slova v názvu / popisu / poznámce (`is_text_allowed`), limity 50 seznamů / 300 filmů /
  3 kategorie, čas úpravy.

### Komunita (V3.5.4)
- **`lists.hidden`** – skrytý správcem; vidí ho jen autor a správce (`can_view_list_row(owner, visibility,
  hidden)` – používají ho pravidla RLS i funkce pro web). Autor ho změnit nemůže (nemá právo na sloupec).
- **`list_reports`** – `list_id` (cascade), `reporter_id` (výchozí `auth.uid()`), `reason` (`offensive` / `spam` /
  `spoilers` / `other`), `note` (≤ 300), `status` (`open` / `dismissed` / `hidden`), `created_at`; unikátní
  `(list_id, reporter_id)`. Nahlásit jde jen cizí seznam, který uživatel vidí.
- `community_lists(limit)` – veřejné, neskryté seznamy s aspoň 3 filmy od nejvíc zobrazených (autor,
  4 plakáty, id kategorií); `admin_reported_lists()` a `admin_moderate_list(id, hide)` jen pro správce.

### Sledování seznamů a trend (V4.1.3)
- **`list_follows`** – `list_id` (cascade), `user_id` (výchozí `auth.uid()`, cascade), `created_at`,
  `last_seen_at` (poslední návštěva seznamu); PK `(list_id, user_id)`. Uživatel čte jen své řádky, zapisuje se
  jen přes `follow_list(id, follow)` (vlastní ani neviditelný seznam sledovat nejde, nejvýš 200 seznamů;
  vrací nový počet sledujících).
- **`list_views.viewed_on`** – od V4.1.3 skutečný den návštěvy i u přihlášených; do `view_count` se přihlášený
  dál počítá jednou navždy, nepřihlášený jednou za den, autor nikdy. Počty se při migraci jednou vynulovaly.
- `register_list_view` sledujícímu zapíše `last_seen_at = now()` (zmizí „Updated“).
- Čas úpravy seznamu (`lists.updated_at`) posune i odebraný film (trigger `list_items_touch_delete`).
- `list_info` vrací navíc `follower_count` a `is_following`; `my_followed_lists()` – sledované seznamy, které
  smím vidět, s `has_update` (`updated_at > last_seen_at`), změněné nahoře.
- **`community_lists` se řadí podle trendu:** různí lidé za posledních 30 dní (`list_views`) + 3 × počet
  sledujících, pak celkový počet zobrazení; vrací navíc `follower_count` a `recent_viewers`.

### Hlídání nových dílů sérií (V3.5.2.3)
- **`films.tmdb_collection_id`** – série TMDB, do které film patří (`belongs_to_collection`); `0` = žádná,
  `null` = ještě nezjištěno. Plní ho import (`tmdb`), přidání filmu v adminu a postupně i kontrola sérií.
- **`universes.tmdb_collection_id`** – série TMDB, ze které kolekce vznikla (kolekce ze série).
- **`series_updates`** – nalezené chybějící díly: `universe_id` (FK, cascade), `tmdb_collection_id`, `tmdb_id`,
  `title`, `release_date`, `poster_path`, `status` (`pending` / `added` / `dismissed`), `found_at`,
  `decided_at`; unikátní `(universe_id, tmdb_id)` – zahozený díl se znovu nenabídne.
- **`admin_state`** – `key` → `value` (jsonb): `series_check` = čas a výsledek poslední kontroly.
- Obě tabulky mají RLS bez pravidel – pracuje s nimi jen Edge Function `admin`.

### Synchronizace se seedem (V3.5.2.1)
- **`universes.source`** – `seed` (podle seedu) / `app` (kolekce vytvořená nebo upravená v aplikaci – název,
  popis, barva, typ, kategorie, obal). Import ji vrátí na `seed`.
- **`seed_removals`** – filmy odebrané z kolekcí a smazané kolekce v admin panelu: `universe_slug`, `tmdb_id`
  (null = celá kolekce), `removed_at`. RLS bez pravidel (jen Edge Functions). `seed-sync` podle nich vyškrtne
  řádky ze seedu, import záznamy dané kolekce smaže.
- Triggery `mark_app_change`, `mark_universe_categories_change` a `log_seed_removal` reagují jen na zápis
  přihlášeného uživatele (admin panel; zapisovat do kolekcí smí jen správce) – Edge Functions (service role)
  si značku nastavují samy.

### `universe_items` – filmy v univerzu
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `bigint` PK | |
| `universe_id` | `bigint` FK → `universes` | |
| `tmdb_id` | `integer` FK → `films` | |
| `release_order` | `integer` | pořadí podle vydání |
| `story_order` | `integer`, null | chronologické pořadí příběhu; `null` = stejné jako vydání |
| `group_label` | `text`, null | oddíl v pořadí vydání (nadpis v pohledu Release), např. „Phase 1“, „Golden Age“ |
| `franchise` | `text`, null | série uvnitř kolekce pro pohled **By series**, např. „Iron Man“, „Toy Story“; `null` = film bez série (skupina *Standalone* na konci); max. 60 znaků (od V3.0.1) |
| `label` | `text`, null | krátký popisek u názvu, např. „Episode IV – A New Hope“, „Part 2“; max. 60 znaků (od V3.0.1) |
| `is_optional` | `boolean` | vedlejší film (crossover, spin-off) – nepočítá se do postupu |
| `is_upcoming` | `boolean` | film ještě nevyšel (V3.3) – oddíl **Coming soon**, nepočítá se do počtu filmů ani postupu; nastavuje import. Od V3.3.2 rozhoduje hlavně datum: se známým `films.release_date` je film chystaný, dokud premiéra nebyla (v den premiéry se počítá jako vydaný, i když import neproběhl, a naopak budoucí premiéra je chystaná, i když TMDB hlásí „Released“); bez data rozhodne tento příznak. Hranici „do konce roku letos + 5“ počítá web |
| `note` | `text`, null | poznámka ke kroku cesty – proč film vidět (max. 300 znaků, od V1.8) |
| `source` | `text` | `seed` (výchozí – položka ze seedu; import ji smaže, když v seedu chybí) / `request` (z požadavku nebo kolekce ze série, V3.5.2) / `admin` (přidaná nebo upravená v admin panelu – nastaví trigger, V3.5.2.1). Ne-`seed` položky import **nesmaže** a `scripts/sync-seed.sh` je propíše do seedu; dalším importem se z nich stane `seed` |

Unikátní dvojice (`universe_id`, `tmdb_id`) – jeden film je v univerzu nejvýš jednou,
ale může být ve více univerzech.

### `watches` – zhlédnutí
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `bigint` PK | |
| `user_id` | `uuid` FK → `profiles` | |
| `tmdb_id` | `integer` FK → `films` | |
| `watched_on` | `date` | výchozí dnešek |
| `rating` | `smallint`, null | 1–10 (později) |
| `note` | `text`, null | (později) |
| `created_at` | `timestamptz` | |

- **+1** = nový řádek, **−1** = smazání nejnovějšího řádku daného filmu.
- Počet zhlédnutí = `count(*)` pro dvojici (`user_id`, `tmdb_id`).

### `watchlist` – chci vidět
| Sloupec | Typ | Poznámka |
|---|---|---|
| `user_id` | `uuid` FK → `profiles` | PK spolu s `tmdb_id` |
| `tmdb_id` | `integer` FK → `films` | |
| `added_at` | `timestamptz` | |

### `film_favorites`, `collection_favorites`, `jump_back_hidden` – oblíbené a Naskoč zpět (V4.8)
| Tabulka | Sloupce (klíč tučně) |
|---|---|
| `film_favorites` | **`user_id`**, **`tmdb_id`**, `added_at` – i neviděné a chystané filmy |
| `collection_favorites` | **`user_id`**, **`universe_id`**, `added_at` |
| `jump_back_hidden` | **`user_id`**, **`tmdb_id`**, `hidden_until` – „Teď ne“: do toho dne se film nenabídne |

Se smazaným účtem, filmem nebo kolekcí zmizí i tyhle řádky. Oblíbené nedávají XP.

### `ratings` – hodnocení filmů (V3.2)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `user_id` | `uuid` FK → `profiles` | PK spolu s `tmdb_id`; výchozí `auth.uid()` |
| `tmdb_id` | `integer` FK → `films` | |
| `score` | `smallint` | 1–10 = **hvězdičky × 2** (0,5–5 ★ po půlkách) |
| `created_at`, `updated_at` | `timestamptz` | `updated_at` hlídá trigger `ratings_touch` |

- RLS: každý vidí a mění **jen svoje** hodnocení. Smazání účtu smaže i hodnocení (cascade).
- **`film_rating_stats(p_ids integer[])`** (security definer, i pro nepřihlášené) vrací pro seznam filmů jen
  `average` (0,5–5, zaokrouhleno na desetiny) a `votes` – nikdy, kdo jak hodnotil. Nejvýš 1000 filmů na volání.

### `friendships` – přátelé (V3.4.1)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `requester_id` | `uuid` FK → `profiles` | kdo žádost poslal; PK spolu s `addressee_id` |
| `addressee_id` | `uuid` FK → `profiles` | komu |
| `status` | `text` | `pending` (čeká na odpověď) / `accepted` (přátelé) |
| `created_at` | `timestamptz` | kdy byla žádost odeslána |
| `responded_at` | `timestamptz`, null | kdy byla přijata |

- Jedna dvojice jen jednou (unikátní index na `least/greatest` obou ID), sám sebe požádat nejde.
- RLS: číst jde **jen vlastní** řádky; **zápis přímo do tabulky nejde** – jen přes funkce níže (pracují s nickem,
  ID účtů web nedostane). Smazání účtu smaže i přátelství (cascade).
- Ochrana proti spamu: nejvýš 50 nevyřízených odeslaných žádostí a 500 přátel.

### Požadavky na filmy (V3.5.1)
**`film_requests`** – jeden požadavek: `id`, `user_id` (FK → `profiles`, cascade), `note` (≤ 300 znaků, vidí jen
autor a správce), `created_at`. Od V3.5.2 i **`kind`** (`films` = libovolné filmy / `collection` = díly jedné série
TMDB), **`tmdb_collection_id`** (série u požadavku na kolekci – vyplněná právě tehdy, když `kind = 'collection'`,
omezení `film_requests_series_check`) a **`collection_name`** (název série z TMDB, ≤ 120 znaků).
Od V4.3.1 i `kind = 'custom'` – **vlastní kolekce** z libovolných filmů; `collection_name` je pak název od uživatele
(povinný – `film_requests_custom_name_check`), `tmdb_collection_id` je null.

**`film_request_items`** – filmy v požadavku: `id`, `request_id` (FK, cascade), `tmdb_id`, `title`,
`release_date`, `poster_path` (údaje z TMDB v okamžiku požadavku – film ještě není v `films`), `status`
(`pending` / `added` / `rejected`), `universe_id` (kam správce film zařadil, null = bez kolekce), `decided_at`.
Unikátní `(request_id, tmdb_id)`. Od V4.3.1 u požadavku na kolekci i **`position`** (pořadí od uživatele),
**`group_label`** (Section), **`franchise`** (Series) a **`label`** (Label) – každý ≤ 60 znaků; správce je při
schválení dostane předvyplněné v editoru.
Od V4.3.3 u zamítnutého filmu **`reject_reason`** (`in_mmd` / `similar` / `not_released` / `not_movie` /
`off_topic` / `duplicate` / `needs_changes` / `left_out` / `other`; web ho přeloží) a **`reject_note`**
(poznámka správce, ≤ 300 znaků) – obojí vidí autor požadavku.

**`film_request_votes`** – +1: `(tmdb_id, user_id)` PK, `created_at`.

- RLS: požadavky a jejich filmy vidí **jen autor a správce**; autor smí **zrušit** požadavek, o kterém se ještě
  nerozhodlo. **Zakládat požadavky jde jen přes Edge Function `requests`** (údaje o filmech bere z TMDB sama,
  limity podle úrovně (V4.4, `user_perks`): 30–50 filmů v požadavku – do V4.3.1 20, 5–10 nevyřízených požadavků; název vlastní kolekce a texty
  bez zakázaných slov – `is_text_allowed`). Hlasy: vlastní, jen u filmu, který čeká
  (`film_request_pending()`), zrušit vlastní.
- Rozhodnutí (Edge Function `admin`, akce `request-decide`) platí pro film ve **všech** čekajících požadavcích;
  od V4.3.3 zamítnutí u požadavku na kolekci (`only_this`) jen pro danou položku.
- Požadavek na kolekci (V3.5.2): funkce `requests` ověří podle TMDB, že všechny filmy patří do jedné série
  (jinak chyba `not_same_series`), aspoň 2 filmy, série ještě nemá kolekci v MMD ani čekající požadavek.
  Správce z něj vytvoří kolekci akcí `request-create-collection` funkce `admin`.
- **`wanted_films(query, status)`** – jeden řádek na požadovaný film pro všechny přihlášené: `title`,
  `release_date`, `poster_path`, `status` (čeká-li aspoň jeden → `pending`), `wants` (žadatelé + hlasy),
  `i_want`, `requested_by_me`, `first_requested`. Jména žadatelů neprozrazuje.
- **`similar_collections(tmdb_ids, name)`** (V4.3.3) – nejvýš 5 kolekcí podobných požadavku: aspoň 2 společné
  filmy a zároveň polovina výběru nebo polovina filmů kolekce, anebo podobný název (bez „The“ / „Collection“).
  Vrací `slug`, `name`, `kind`, `overlap`, `total`, `name_match`. Jen veřejné údaje katalogu – smí kdokoli.
- **`other_films`** (pohled) – filmy v `films`, které nejsou v žádné kolekci (schválené požadavky, filmy přidané
  adminem). Čte se v hledání; na profilu a ve statistikách jsou jako *Other movies*.

### Úroveň a výhody (V4.4)
**`user_progress`** – úroveň spočítaná v databázi: `user_id` (PK, FK → `profiles`, cascade), `xp`, `level`,
`stale` (po zhlédnutí přepočítat), `computed_at`. Číst smí jen vlastník, zapisují jen funkce níže.
- **`compute_user_xp(user)`** – XP přesně jako web (`achievements.js`): 10 za nový film, 3 za další zhlédnutí,
  10 za každý povinný film dokončené kolekce, XP za úrovně achievementů (First, Collector, Screen Time, Marathon,
  Rewatcher, Completionist, Pathfinder, Auteur, fanoušci kategorií – 25 / 50 / 100 / 200 / 400 / 800). Chystané
  filmy (premiéra po dnešku podle Europe/Prague) se nepočítají. Jen `service_role` a další funkce.
- **`xp_for_level(level)`**, **`level_from_xp(xp)`**, **`tiers_xp`**, **`scaled_tiers`** – stejné vzorce jako web.
- **`user_level(user)`** – uložená úroveň, nebo nově spočítaná (když je `stale` nebo starší než den).
  Triggery `watches_progress_*` (insert / update / delete, jednou za příkaz) nastaví `stale`.
- **`level_perks(level)`** – limity podle úrovně (stejná tabulka jako `web/js/perks.js`):
  úroveň 1: 5 otevřených požadavků, 30 filmů v požadavku, 300 filmů v seznamu, 50 seznamů; 5: 6 / 30 / 400 / 50;
  10: 7 / 40 / 500 / 60; 16: 8 / 40 / 600 / 70; 20: 9 / 50 / 800 / 80; 25: 10 / 50 / 1 000 / 100.
- **`user_perks(user)`** (Edge Function `requests`) a **`my_perks()`** (web) – `{ level, xp, perks, next }`;
  **`user_limit(user, perk)`** – jeden limit pro triggery seznamů (`check_list`, `check_list_item`).

**`user_badges`** – odznaky: `(user_id, badge)` PK, `badge` zatím jen `elite`, `granted_at`. Číst smí kdokoli,
přidat / odebrat jen správce (`is_admin()`). **`badges_for(usernames[])`** – odznaky podle nicků (jen nick a odznaky).

### `admin_log` – deník správců (V4.4.6)
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `bigint` PK (identity) | |
| `admin_id` | `uuid` FK → `profiles` (set null) | kdo změnu udělal; smazaný účet = `null` |
| `action` | `text` | kód akce (`save-collection`, `grant-admin`, `decide-requests`…), 1–60 znaků |
| `target` | `text` | čeho se týká (slug kolekce, nick, slovo…), max. 200 znaků |
| `details` | `jsonb` | podrobnosti (počty filmů, přidané filmy, odznak…) |
| `created_at` | `timestamptz` | |

- Číst smí jen správce (záložka *Activity*). Zapisuje Edge Function `admin` (service role) a web přes
  `admin_log_action()` – přímý zápis z prohlížeče je zakázaný.

### `blocked_words` – zakázaná slova v nickách (V2.3)

| Sloupec | Typ | Popis |
|---|---|---|
| `id` | `bigint` | identifikátor |
| `word` | `text` | slovo – malá písmena a číslice, 2–30 znaků |
| `match_mode` | `text` | `contains` = kdekoli v nicku, `exact` = celý nick (pro slova, která by blokovala nevinné nicky) |
| `reserved` | `boolean` | vyhrazené slovo (V4.4.6.1) – zakázané běžným uživatelům, agent (správce) ho v nicku mít smí; v textech seznamů se nekontroluje |
| `created_at` | `timestamptz` | kdy bylo přidáno |

### `heartbeat` – keep-alive
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `bigint` PK | |
| `pinged_at` | `timestamptz` | |

Zapisuje do ní jen GitHub Action přes databázovou funkci `ping()`; drží se jen posledních pár řádků.

## Pohledy a funkce

- **`universe_progress`** (pohled) – pro přihlášeného uživatele u každého univerza: počet filmů (bez volitelných a chystaných – V3.3; chystaný film se v den premiéry počítá sám – V3.3.1), počet viděných, procento.
- **`my_film_counts`** (pohled) – počet zhlédnutí a datum posledního zhlédnutí pro každý film uživatele.
- **`ping()`** (funkce) – zapíše řádek do `heartbeat` a smaže staré.
- **`remove_latest_watch(tmdb_id)`** – −1: smaže nejnovější zhlédnutí a vrátí nový počet.
- **`admin_save_collection(universe_id, universe, categories, items, removed)`** (V4.3.1) – editor kolekce v admin
  panelu uloží všechny změny **najednou v jedné transakci**: změněné údaje kolekce (název, popis, barva, typ, obal),
  kategorie, všechny filmy v novém pořadí (oddíl, série, popisek, pořadí v příběhu, volitelný, poznámka; bez `id`
  = nový film, musí už být ve `films`) a ID odebraných položek. Běží s právy přihlášeného (security invoker) – jen
  správce (`is_admin()`), platí RLS i triggery pro sync-seed. Přepisuje jen řádky, které se opravdu změnily.
- **`is_username_available(username)`** – je nickname volný? (smí i nepřihlášený, vrací jen ano / ne)
- **`email_for_username(username)`** – e-mail k nicku pro přihlášení nickem; smí ji volat **jen `service_role`** (Edge Function `login`).
- **`remove_watched_from_watchlist()`** (trigger na `watches`) – po zhlédnutí film zmizí z watchlistu.
- **`is_admin()`** – je přihlášený uživatel správce? (používají ji pravidla RLS admin panelu)
- **`is_owner()`** (V4.4.6) – je přihlášený uživatel vlastník? (admin panel podle ní ukáže tlačítka role správce)
- **`admin_log_action(action, target, details)`** (V4.4.6) – zápis do deníku správců z webu; jen správce (jinak `42501`).
- **`admin_log_recent(limit)`** (V4.4.6) – posledních N záznamů deníku (max. 500) s nickem správce; jen správce.
- **`user_favorites(p_username)`** (V4.8) – oblíbené podle nicku `{ films, collections }`, naposledy přidané první; jen
  veřejný profil, přítel, nebo já sám (jinak `null`). „Teď ne“ nevrací nikdy.
- **`search_descriptions(p_lang, p_query, p_limit)`** (V4.7) – filmy podle slov v popisu, nejlepší shoda první:
  `tmdb_id` a popis, ve kterém se našla. Smí ji volat kdokoli. Film bez popisu v jazyce se hledá v angličtině.
  Pomocné funkce `search_plain` (bez diakritiky), `search_stem` (slovo bez koncovky), `search_vector`, `search_query`;
  indexy GIN `films_overview_search_idx` a `film_translations_overview_search_idx` nad výrazem (žádný sloupec navíc).
- **`film_titles(lang)`** – názvy filmů v jazyce (překlad z TMDB); od V4.4.6 i **původní název** filmů natočených v tomhle
  jazyce, když TMDB překlad názvu nemá (*Jak svět přichází o básníky* v češtině).
- **`public_profile(username)`** (V2.0) – veřejný profil jako JSON `{ username, member_since, watches: [{ tmdb_id, watched_on, created_at, film }] }`,
  nebo `null`, když profil neexistuje **nebo je soukromý** (navenek se neliší). Smí i nepřihlášený. Nevrací e-mail, id,
  admin, watchlist ani hodnocení a poznámky ke zhlédnutí.
  **Od V3.4.1:** plná data vrací i **příteli** (i u soukromého profilu) a navíc `is_public` a `friendship`
  (`none` / `friend` / `incoming` / `outgoing` / `self`). Cizí soukromý profil vrací přihlášenému jen
  `{ username, private: true, friendship }` – žádná další data; nepřihlášenému dál `null`.
  **Od V3.4.2:** příteli navíc `ratings: [{ tmdb_id, score }]` (porovnání); ostatním `ratings = null`.
- **`search_public_profiles(query)`** (V2.0) – veřejné profily, jejichž nick obsahuje dotaz (od 2 znaků, max. 10,
  začínající dotazem první). Vrací jen `username` a `member_since`. Od V3.4.1 ji web nepoužívá (nahradila ji `search_people`).
- **`search_people(query)`** (V3.4.1) – veřejné profily a přátelé podle části nicku, soukromý účet jen podle
  **přesného** nicku (a jen pro přihlášené). Vrací `username`, `member_since` (jen u profilů, které smím vidět),
  `visible`, `friendship`.
- **Přátelé (V3.4.1, jen přihlášený):** `send_friend_request(username)` (když mi ten druhý už žádost poslal, rovnou se
  přijme; vrací `sent` / `accepted` / `already_friends` / `already_sent` / `not_found` / `self` / `limit`),
  `respond_friend_request(username, accept)`, `remove_friend(username)` (odebrání přítele, zrušení i odmítnutí
  žádosti), `my_friends()` → `username`, `state` (`friend` / `incoming` / `outgoing`), `since`.
  Pomocné `are_friends()` a `friendship_state()` web volat nesmí.
- **`auth.users.raw_user_meta_data`** (Supabase, `user_metadata`) – web do něj ukládá `username` (při registraci)
  a `lang` (V4.4.6.2 – jazyk e-mailů: `en`, `cs`, `de`, `es`, `uk`; čtou ho jen šablony e-mailů jako `.Data.lang`).
  Uživatel si ho může změnit sám, nesmí se podle něj řídit oprávnění.
- **Změna e-mailu (V4.4.6.3)** – nová adresa čeká v `auth.users.email_change` (web ji vidí jako `user.new_email`),
  po potvrzení ji Supabase přepíše do `email`. Vlastní tabulky e-mail neobsahují, nic dalšího se nemění.
- **`handle_new_user()`** (trigger na `auth.users`) – založí profil s nickem z registrace, u Google `user_xxxxxxxx`.

Výpočty běží v databázi, ne v prohlížeči – web dostane hotová čísla jedním dotazem.

**Moderace nicků (V2.3):**
- **`normalize_username(text)`** – malá písmena, `0→o 1→i 3→e 4→a 5→s 7→t 8→b @→a $→s`, bez ostatních znaků,
  sloučená opakovaná písmena (`F_u-u-uck` → `fuck`, `k0k0t` → `kokot`).
- **`username_allowed(username, staff)`** (V4.4.6.1) – neobsahuje nick zakázané slovo? `staff = true` = nick agenta,
  vyhrazená slova (`reserved`) se pak nepočítají; automatický nick `user_xxxxxxxx` je vždy povolený.
- **`is_username_allowed(username)`** – totéž pro web (smí i nepřihlášený); od V4.4.6.1 přihlášený agent smí
  vyhrazená slova.
- **Trigger `profiles_username_allowed`** – při každém vložení nebo změně nicku; zakázaný nick skončí chybou
  `username_not_allowed` (agent – `is_admin` v témže řádku – smí vyhrazená slova).
- **`handle_new_user()`** – při registraci se zakázaným, neplatným nebo obsazeným nickem dostane účet automatický
  nick (uživatel si pak zvolí jiný).
- **`flagged_profile_ids()`** – účty (mimo správce), jejichž nick porušuje pravidla; jen `service_role`
  (Edge Function `admin`).

## Pravidla přístupu (Row Level Security)

| Tabulka | Čtení | Zápis |
|---|---|---|
| `films` | kdokoli (i nepřihlášený – náhled univerz) | jen Edge Functions (`tmdb`, `admin`) |
| `universes`, `universe_items`, `categories`, `universe_categories` | kdokoli (i nepřihlášený – náhled kolekcí) | správce (`is_admin()`), Edge Function `tmdb` |
| `profiles` | jen vlastní řádek; profily ostatních jen přes funkce `public_profile` / `search_people` (veřejné a přátelé) | jen vlastní řádek, jen sloupce `username` a `is_public` |
| `watches` | jen vlastní řádky; zhlédnutí veřejných profilů a přátel (film + datum) jen přes `public_profile` | jen vlastní řádky |
| `friendships` | jen vlastní řádky (kde jsem jedna ze stran) | nikdo přímo – jen funkce přátel (V3.4.1) |
| `user_progress` | jen vlastník | jen funkce (`user_level`, triggery) (V4.4) |
| `user_badges` | kdokoli | jen správce (V4.4) |
| `film_requests`, `film_request_items` | autor a správce; souhrn pro všechny přihlášené přes `wanted_films` | založit jen Edge Function `requests`; autor smí zrušit nerozhodnutý požadavek; rozhodnutí jen funkce `admin` (V3.5.1) |
| `film_request_votes` | jen vlastní | vlastní +1 u čekajícího filmu (V3.5.1) |
| `watchlist` | jen vlastní řádky (vždy soukromý) | jen vlastní řádky |
| `film_favorites`, `collection_favorites` | jen vlastní řádky; ostatní přes `user_favorites()` | jen vlastní řádky |
| `jump_back_hidden` | jen vlastní řádky (vždy soukromé) | jen vlastní řádky |
| `blocked_words` | jen správce | jen správce |
| `heartbeat` | nikdo | jen funkce `ping()` |

Vlastní sbírky uživatelů jsou **seznamy** (`lists`, V3.5.3) – sloupec `universes.owner_id` z V1 se nikdy nepoužil
a ve V3.6.2 byl smazán; kolekce čte kdokoli (pravidlo „Universes are readable“).

**Výkon pravidel (V3.6.2):** pravidla volají `(select auth.uid())` a `(select public.is_admin())` místo přímého
volání – Postgres hodnotu spočítá jednou za dotaz, ne pro každý řádek. Nová pravidla piš stejně. Cizí klíče,
podle kterých se hledá nebo maže, mají vlastní index (`universe_items.tmdb_id`, `watches.tmdb_id`,
`watchlist.tmdb_id`, `universes.cover_tmdb_id`, `film_request_items.universe_id`, `film_request_votes.user_id`,
`list_categories.category_id`, `list_reports.reporter_id`).
