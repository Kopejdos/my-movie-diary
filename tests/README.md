# Testy (V3.6.2)

Rychlé testy **logiky webu** – bez prohlížeče, bez databáze a bez instalace balíčků.
Moduly z `web/js` se načtou přímo v Node.js; klient Supabase se podvrhne (`stub-supabase.mjs`).

## Spuštění

Potřeba je jen **Node.js 20 nebo novější** (https://nodejs.org – verze LTS). V kořeni repozitáře:

```bash
node --test
```

Node sám najde všechny soubory `*.test.mjs`. Výsledek je na konci výpisu (`# pass …`, `# fail 0`).
Jeden soubor: `node --test tests/levels.test.mjs`.

## Co se testuje

| Soubor | Co hlídá |
|---|---|
| `levels.test.mjs` | prahy úrovní (100 / 450 / 1 950 / 10 400 … 79 150 XP), tituly Extra … Legend, postup k další úrovni |
| `achievements.test.mjs` | XP za nové filmy, opakování a dokončené kolekce; Auteur (kolekce režisérů, V4.3.5); *Seen before* se nepočítá do času ani Marathonu; datum odemčení |
| `search.test.mjs` | normalizace textu (diakritika, apostrofy, `&`, cyrilice), pořadí výsledků, „spiderman“ = „Spider-Man“, hledání podle roku i podle anglického názvu přeloženého filmu; od V4.7 překlepy, krátká slova a úryvek popisu |
| `soon-filter.test.mjs` | hledání a filtr na stránce Coming soon (V4.4.5): text v názvu, roku i kolekci, „spiderman“, druh a žánr na téže kolekci, jen watchlist, počty u záložek a žánrů |
| `settings.test.mjs` | nastavení vzhledu (V4.0): výchozí hodnoty, pořadí vzhledů (V4.9), vlastní barva a názvy barev (V4.9.1), neplatné volby se ignorují, zápis na `<html>` |
| `texts.test.mjs` | jazyky (V4.2): každý slovník má všechny texty mimo admin, žádné navíc, stejné `{0}` jako angličtina a tvary podle počtu (1 / 2 / 5 / 21…) |
| `catalog-i18n.test.mjs` | přeložená data katalogu (V4.2.2): soubory `catalog.<jazyk>.json` mají správný tvar, žádné prázdné texty a stejné kolekce ve všech jazycích |
| `add-pack.test.mjs` | balíček kolekcí do seedu (V4.3.2): nové kolekce na konec, úpravy existujících, `addFilms` – filmy na konec existující kolekce (V4.4.5), od V4.4.6 do své skupiny podle roku (`insertAfter`), `fix` – doplnění ID filmu v TMDB a přejmenování ve všech kolekcích, ostatní řádky beze změny, opakované spuštění nic nepřidá, CRLF; platnost balíčků V4.3.2, V4.3.5 (režiséři po desetiletích, cesty s poznámkami, 98 vítězů Oscara) V4.3.6 (bez kolekcí, které už v katalogu jsou) V4.3.7 (nové kategorie, Ghibli + Anime), V4.3.8 (jen existující kategorie) V4.4.1 (28 kolekcí, režiséři po desetiletích, úpravy jen typu a popisu) V4.4.2 (16 režisérů – desetiletí sedí s rokem, 6 výběrů, Neon) V4.4.3 (AFI 100 se štítky pořadí, 70 mezinárodních vítězů se zemí) V4.4.4 (10 zemí a 40 režisérů po desetiletích) V4.4.5 (jen `addFilms`, filmy od 2026) a V4.4.6 (opravy bez duplicit, filmy Bud Spencera a Terence Hilla ve svých skupinách, série Short Circuit) a V4.12.1 (každý film s číslem TMDB, stejný film všude stejné, překlady kolekcí); další cíl katalogu (2 000, pak po 500) |
| `film-detail.test.mjs` | detail filmu (V4.4.6): bezpečný klíč traileru, odkaz na YouTube a hledání traileru (původní název + rok), popis v jazyce / anglicky, kdy znovu hledat trailer (30 dní), kolekce filmu v pořadí přehledu |
| `admin-team.test.mjs` | admin tým (V4.4.6): správce spravuje běžné uživatele, ne jiné správce ani roli; vlastník ano, ale ne sebe a jiného vlastníka; popisky a shrnutí deníku správců (od V4.4.6.1 „agent“) |
| `collection-texts.test.mjs` | překlady kolekcí (V4.3.4): oprava z databáze → soubor → angličtina, rozdíly proti návrhům z TMDB (ne u „Keep ours“), co uložit po ruční úpravě (návrat na soubor = smazání opravy) |
| `guide.test.mjs` | průvodce pro nováčky (V4.3.4): která prohlídka se kde spustí, kratší verze bez přihlášení, texty všech kroků, zapamatování i bez úložiště |
| `perks.test.mjs` | výhody za úroveň (V4.4): tabulka limitů v JS = SQL (`level_perks`), limity se s úrovní nesnižují, další úroveň / která úroveň zvedne limit, vzorec úrovní a XP achievementů v JS = SQL |
| `account-language.test.mjs` | jazyk uložený u účtu (V4.4.6.2): registrace, doplnění u starších účtů, změna v Settings (i před přihlášením), opakování po chybě |
| `film-page.test.mjs` | stránka filmu (V4.5): číslo z adresy, žánry a země (i zaniklé), štáb, kolekce osob, řazení a kontrola dat zhlédnutí |
| `jump-back.test.mjs` | Naskoč zpět (V4.8): body za čas, počet a oblíbené, kdy se film vrátí, denní losování, „Teď ne“ |
| `favorites.test.mjs` | oblíbené (V4.8): co mají v oblíbených oba přátelé |
| `film-details-function.test.mjs` | Edge Function `tmdb`, akce `film-details` (V4.5): výběr údajů z TMDB, uložení, obnova, výpadek TMDB; databázi nahrazuje `stub-edge.mjs`, Node.js bez podpory TypeScriptu test přeskočí |
| `tmdb-refresh.test.mjs` | obnova dat z TMDB (V4.10): akce `refresh` funkce `tmdb` (údaje, překlady a obsazení, zmizelý film, výpadek TMDB, požadavky mimo katalog) a stav v admin panelu; Node.js bez podpory TypeScriptu test přeskočí |
| `catalog-fill.test.mjs` | hromadné doplnění katalogu (V4.12.2): akce `fill` funkce `tmdb` (uložení filmu, nevhodné a chystané filmy, výpadek TMDB, podmínky hledání) a stav v admin panelu; Node.js bez podpory TypeScriptu test přeskočí |
| `catalog-store.test.mjs` | katalog v prohlížeči (V4.11): stejný tvar dat jako z databáze, první návštěva, změny na pozadí, úprava v admin panelu, výpadek, poškozené úložiště |
| `service-worker.test.mjs` | service worker (V4.11): soubory z mezipaměti, nová verze hned při prvním načtení, offline, nedokončené nasazení, úplný seznam souborů |
| `film-filing.test.mjs` | Edge Function `admin`, automatické řazení (V4.6): režisér rovnou, herec a studio jako návrh, MCU, fronta při výpadku TMDB, propojení kolekcí s osobami, zdroje; Node.js bez podpory TypeScriptu test přeskočí |
| `filing-web.test.mjs` | web k V4.6: seskupení návrhů, zdroj ze stavitele, filmy bez kolekce v Coming soon a v Co dneska, achievement Starstruck |
| `email-change.test.mjs` | změna e-mailu (V4.4.6.3): ověření hesla, první heslo u účtu z Googlu, opakovaná žádost, kódy chyb, čekající adresa, návrat z odkazu |
| `email-templates.test.mjs` | šablony e-mailů a předměty v `supabase/templates/` (V4.4.6.2): pět jazyků, nic nezůstalo anglicky, neznámý jazyk = angličtina, oslovení s nickem i bez něj, předmět do 255 znaků; oznámení na starou adresu neprozradí novou (V4.4.6.3) |
| `theme.test.mjs` | každá barva kolekce ze `supabase/seed/universes.json` dá tlačítko s kontrastem aspoň 4,5 : 1 (WCAG AA) |
| `styles.test.mjs` | vzhledy (V4.9): kontrast textu a tlačítek aspoň 4,5 : 1 pro 5 vzhledů × světlý / tmavý × všechny pevné barvy a 343 vlastních (V4.9.1); hodnoty čte přímo z CSS |

## Pomocné soubory

- `setup.mjs` – importuje se jako první v každém testu: zaregistruje `hooks.mjs` a doplní minimum z prohlížeče
  (`window`, `localStorage`) a anglický jazyk (jinak by testy na českých Windows běžely česky);
  `web("soubor.js")` vrátí cestu k modulu webu.
- `hooks.mjs` – při načítání modulů přesměruje `./supabase.js` na `stub-supabase.mjs`.
- `email-template.mjs` – vyhodnotí šablonu e-mailu jako Supabase (Go), ale jen zápis, který šablony používají;
  na neznámém zápisu skončí chybou.

## Kdy spustit

Po změně levelování, achievementů, hledání, textů (nový klíč v `en.js` = doplnit ho do všech jazyků) nebo barev kolekcí – a před vydáním verze.
`theme.test.mjs` hlídá, že automatické ztmavení barvy na tlačítkách (`fillFor` ve `web/js/colors.js`)
stačí pro každou kolekci – i pro ty, které teprve přibudou v seedu.
