# Projektová rozhodnutí

Přehled rozhodnutí, která padla během vývoje, a důvody, proč padla.
Aktualizuje se na konci každé fáze.

## Základ projektu

| Co | Rozhodnutí |
|---|---|
| Název | **My Movie Diary** (zkráceně **MMD**) |
| Repozitář | `github.com/Kopejdos/my-movie-diary` (veřejný), větev `main`, každá dokončená fáze má tag verze (`faze-N` do V1.0, od V1.1 `vX.Y`) |
| Web | `https://kopejdos.github.io/my-movie-diary/` |
| Typ aplikace | webová stránka jako **PWA** – na telefonu jde přidat na plochu a chová se jako aplikace |
| Frontend | HTML, CSS, čistý JavaScript (ES moduly), **bez build kroku** |
| Hosting | **GitHub Pages**, nasazuje GitHub Actions ze složky `web/` |
| Databáze a přihlašování | **Supabase** (PostgreSQL), bezplatný plán, region West EU (Irsko) |
| Data o filmech | **TMDB API** přes Supabase Edge Function |
| Jazyk | aplikace, kód a data **anglicky**; README anglicky (veřejný repozitář); dokumentace v `docs/` česky |
| Licence | MIT |

## Proč právě takhle

### Zavržené varianty
- **Lokální aplikace** (každý si ji spouští sám) – žádná synchronizace mezi mobilem a PC, každý uživatel by si musel udržovat vlastní seznamy filmů.
- **Školní server (PHP + MySQL)** – přihlašování, hesla a zabezpečení by se psaly ručně; navíc dočasné řešení a nejasná pravidla pro provoz služby pro jiné lidi.
- **Hukot.net** – placený webhosting se stejnou nevýhodou jako školní server.
- **MongoDB (Atlas)** – jen databáze bez přihlašování a API (potřeboval by vlastní backend); NoSQL se nehodí na relační data (uživatel → zhlédnutí → film → univerzum).
- **Firebase** – dobrá služba bez uspávání, ale NoSQL a silná vazba na Google. Záložní varianta.

### Proč Supabase
- Normální SQL (PostgreSQL) – data jsou relační.
- Přihlašování hotové (e-mail + heslo, Google), žádný vlastní backend.
- Přístupová práva se nastavují v databázi (**Row Level Security**) – frontend komunikuje s databází přímo.
- Open source: kdyby jednou vznikl vlastní server, data se přestěhují dumpem databáze a aplikace se skoro nezmění.
- **Omezení bezplatného plánu:** projekt bez aktivity v databázi se po 7 dnech uspí. Řeší se GitHub Action, která do databáze pravidelně zapíše (viz Keep-alive).

### Proč GitHub Pages a bez build kroku
- Zdarma, nasazení po každém `git push`, žádný server.
- Bez npm a bundleru: soubory ve `web/` se nasazují přesně tak, jak jsou. Knihovna `supabase-js` je uložená v projektu jako jeden předpřipravený soubor (`web/vendor/`, od V1.4.1; dřív z CDN jsDelivr).
- Navigace v aplikaci přes **hash router** (`#/universe/mcu`) – GitHub Pages neumí přesměrovat neznámé adresy na `index.html`, s hashem to není potřeba.
- Pages z privátního repozitáře je placená funkce, proto je repozitář veřejný – nesmí v něm být žádné tajné klíče (viz Bezpečnost).

### Proč TMDB přes Edge Function
- Názvy, plakáty, roky a délky filmů se nepíšou ručně – bere je TMDB.
- TMDB token by byl v prohlížeči vidět každému, proto ho drží jen **Edge Function** na serveru Supabase (tajemství `TMDB_READ_TOKEN`). Web volá funkci, funkce volá TMDB.
- Údaje o filmech se **ukládají do tabulky `films`** (cache) – web je pak nezávislý na rychlosti TMDB a nevolá TMDB při každém zobrazení.
- Podmínka TMDB: v aplikaci i v README musí být uvedeno „This product uses the TMDB API but is not endorsed or certified by TMDB.“ a logo TMDB.

### Proč „zhlédnutí“ místo zaškrtávátka
- Místo zaškrtávátka je **counter +1 / −1**, ale v databázi se neukládá číslo – ukládá se **každé zhlédnutí jako záznam** (datum, později hodnocení a poznámka).
- Počet zhlédnutí se jen spočítá. Navíc tak zůstane historie: kdy naposledy, co letos, kolik hodin celkem.
- Film je „viděný“, když má aspoň jedno zhlédnutí. Z toho se počítá postup v univerzu.
- **−1 smaže nejnovější zhlédnutí** daného filmu.

## Bezpečnost – co kam patří

| Údaj | Kde je | Veřejné? |
|---|---|---|
| Project URL Supabase | `web/js/config.js` v repozitáři | ano |
| Publishable key Supabase (`sb_publishable_…`) | `web/js/config.js` v repozitáři | ano – bezpečnost zajišťuje RLS |
| TMDB Read Access Token | Supabase → Edge Functions → Secrets (`TMDB_READ_TOKEN`) | **ne** |
| Správcovský klíč pro import | Supabase → Edge Functions → Secrets (`MMD_ADMIN_KEY`) + správce hesel | **ne** |
| Google Client ID | Google Cloud + Supabase → Authentication → Google | ano (je vidět při přihlášení) |
| Google Client secret | jen Supabase → Authentication → Google | **ne** |
| Heslo admin účtu | jen správce hesel | **ne** |
| Heslo k databázi | jen ve správci hesel | **ne** |
| Secret key Supabase | nikde – kód ho nepotřebuje | **ne** |

Nastavení projektu Supabase: Data API zapnuté, automatické zpřístupnění nových tabulek **vypnuté**, automatické RLS **zapnuté**. Každá tabulka tak začíná zamčená a přístup se jí povoluje výslovně v migraci.

**Veřejné profily (V2.0):** pravidla RLS u `profiles` a `watches` zůstala „jen vlastní řádky“. Data cizích uživatelů vrací
jen funkce `public_profile` a `search_public_profiles` (`security definer`, `search_path = ''`) a jen u profilů, které
uživatel sám zveřejnil. Ven jde nick, měsíc registrace a zhlédnutí (film + datum) – nikdy e-mail, id účtu, admin,
watchlist, hodnocení ani poznámky.

## Architektura

```
Prohlížeč (web/ na GitHub Pages)
   │  supabase-js + publishable key
   ▼
Supabase
   ├── Auth            přihlášení (e-mail + heslo, Google)
   ├── PostgreSQL      tabulky + Row Level Security
   ├── Edge Function   login – přihlášení nickem (k nicku dohledá e-mail na serveru)
   ├── Edge Function   admin – hledání v TMDB, přidání filmu, správa uživatelů (jen správce)
   └── Edge Function   tmdb  – dotahuje data z TMDB do tabulky films
                          │  TMDB_READ_TOKEN
                          ▼
                       TMDB API

Google (OAuth) ──► Supabase Auth ──► zpět na web (?code=… → relace)
```

### Struktura repozitáře

```
my-movie-diary/
├── .github/workflows/
│   ├── deploy-pages.yml      nasazení web/ na GitHub Pages
│   └── keep-alive.yml        pravidelný zápis do databáze
├── scripts/
│   └── import.sh             import kolekcí ze seedu (reporty do import-reports/)
├── docs/
│   ├── decisions.md          tento dokument
│   ├── data-model.md         tabulky a pravidla přístupu
│   └── setup.md              jak projekt zprovoznit od nuly
├── supabase/
│   ├── migrations/           SQL skripty (struktura databáze, verzovaná v Gitu)
│   ├── seed/                 seznamy univerz a filmů
│   └── functions/
│       ├── tmdb/             import filmů z TMDB (ze seedu)
│       ├── login/            přihlášení nickem
│       └── admin/            akce admin panelu (TMDB, uživatelé)
└── web/
    ├── index.html            jediná stránka aplikace
    ├── privacy.html          zásady ochrany osobních údajů (podmínka Googlu)
    ├── manifest.webmanifest  PWA – název, ikony, režim na celou obrazovku
    ├── sw.js                 service worker – aktualizace a spuštění bez internetu
    ├── icons/                ikony aplikace (filmová klapka „MMD“)
    ├── fonts/                písma Inter, Chakra Petch, Oswald a Nunito (woff2; všechna OFL)
    ├── vendor/               knihovna supabase-js jako jeden soubor (verze v názvu)
    ├── css/style.css         základ, vzhledy Modern a Paper
    ├── css/themes.css        vzhledy Simple, Theater a Party (V4.9)
    └── js/
        ├── app.js            start, hlavička, reakce na přihlášení
        ├── config.js         veřejné adresy a klíče, pravidla registrace
        ├── supabase.js       klient Supabase (z vendor/)
        ├── router.js         navigace přes #/… (i s ?parametry)
        ├── texts.js          všechny texty rozhraní
        ├── dom.js            pomocné funkce pro vykreslování
        ├── theme.js          světlý / tmavý režim, barva univerza
        ├── colors.js         výpočty s barvami – kontrast, čitelná vlastní barva (V4.9.1)
        ├── prefs.js          drobné volby v prohlížeči (pořadí, filtr)
        ├── pwa.js            service worker a instalace na plochu
        ├── auth.js           logika přihlášení (bez vykreslování)
        ├── data.js           logika dat – univerza, zhlédnutí (bez vykreslování)
        ├── admin.js          logika admin panelu (bez vykreslování)
        ├── achievements.js   výpočet achievementů ze zhlédnutí (bez vykreslování)
        ├── search.js         vyhledávání – normalizace textu a pořadí výsledků (bez vykreslování)
        ├── stats.js          statistiky profilu ze zhlédnutí (bez vykreslování)
        ├── social.js         veřejné profily, hledání lidí, sdílení odkazu (bez vykreslování)
        ├── cache.js          mezipaměť katalogu v paměti (V2.1)
        ├── captcha.js        CAPTCHA Cloudflare Turnstile (V2.6)
        ├── ratings.js        hodnocení filmů – data (V3.2)
        ├── today.js          „Co dneska?“ – výběr tří tipů (V3.3, bez vykreslování)
        ├── compare.js        porovnání s kamarádem (V3.4.2, bez vykreslování)
        ├── requests.js       požadavky na filmy – data (V3.5.1)
        └── views/            obrazovky: universes, universe, search, upcoming (Coming soon), friends, compare, requests, admin-requests, stats, public-profile, login,
                              register, profile, watchlist, achievements, admin (univerza, uživatelé), admin-universe, not-found;
                              části: rating (hvězdičky), today (panel Co dneska?), coming-soon (oddíl Coming soon)
```

Pravidla:
- **Logika odděleně od vykreslování:** práce s daty (dotazy do Supabase, výpočet postupu) je v samostatných modulech, obrazovky jen zobrazují.
- **Změny databáze jen přes migrace** v `supabase/migrations/` – nikdy ručním klikáním v Table Editoru (kromě testování dat).
- **Žádné texty natvrdo rozházené po kódu** – texty rozhraní v jednom souboru (příprava na případný další jazyk).

## Univerza (obsah první verze)

| Univerzum | Obsah |
|---|---|
| Marvel Cinematic Universe | jen filmy, skupiny podle fází (Infinity Saga, Multiverse Saga) |
| X-Men | filmy Foxu: hlavní série, Wolverine, Deadpool 1–2, Logan, The New Mutants |
| Spider-Man | skupiny: Raimi, Webb, Spider-Verse, Sony's Spider-Man Universe |
| DC Extended Universe | Man of Steel až Aquaman and the Lost Kingdom |
| DC Universe | od Superman (2025) |
| Batman | Nolanova trilogie, The Batman |
| Alien | Alien 1–4, Prometheus, Covenant, Romulus; skupina AvP jako crossover |
| Studio Ghibli | celá filmografie |
| Pirates of the Caribbean | všech 5 filmů |
| Asterix & Obelix | skupiny: animované a hrané filmy |
| Wizarding World | Harry Potter + Fantastic Beasts |
| Star Wars | hlavní sága a samostatné filmy |
| Middle-earth | Pán prstenů, Hobit (a další filmy ze Středozemě) |
| Jurassic Park | Jurassic Park + Jurassic World |
| Fast & Furious | celá série vč. Hobbs & Shaw |
| Shrek | Shrek 1–4, Puss in Boots |
| The Maze Runner | trilogie Labyrint (Útěk, Zkouška ohněm, Lék na smrt) |
| Mad Max | 5 filmů, pořadí příběhu (Furiosa před Fury Road) – V1.1 |
| Avatar | 3 filmy, další po premiéře – V1.1 |
| Disney Animation | 65 animovaných filmů Walt Disney Animation Studios ve skupinách podle období + 20 hraných remaků (volitelné) – V1.1 |
| Pixar | 31 celovečerních filmů ve skupinách podle desetiletí – V1.1 |
| DreamWorks Animation | 49 animovaných filmů + 2 hrané / hybridní (volitelné) – V1.1 |

- **Jeden film může být ve více univerzech** (Deadpool & Wolverine je v MCU i v X-Men). Zhlédnutí se počítá k filmu, takže se ukáže v obou.
- Seznamy filmů jsou v `supabase/seed/universes.json` (22 univerz, 380 položek); ověřené ve fázích 1b a 9 včetně filmů z let 2025–2026.
- Seriály se nesledují – na to slouží jiná služba.

## Pravidla plánu fází
- Každá fáze je **malá** (zhruba jeden až dva večery) a končí **funkční, nasazenou** verzí webu.
- Fáze, která se ukáže jako příliš velká, se rozdělí na „a“ a „b“.
- **Každá dokončená fáze = nová verze aplikace** (viz Verzování).

## Verzování

Formát **V<hlavní>.<vedlejší>.<oprava>** (např. V1.2.1):

| Část | Kdy se zvyšuje | Příklad |
|---|---|---|
| hlavní | velký milník – aplikace je „hotová“ v nové podobě | V0.7 → **V1.0** (fáze 8, PWA) |
| vedlejší | dokončená fáze (nové funkce) | V1.0 → **V1.1** (fáze 9) |
| oprava | oprava chyby nebo drobnost bez nové funkce | V1.1 → **V1.1.1** |

- **Výjimka V3.0:** velká fáze organizace kolekcí je rozdělená na **V3.0.1** a **V3.0.2** (třetí číslo tu
  znamená část fáze, ne opravu). Případné opravy pak dostanou další číslo (V3.0.3…).
- **Výjimka V3.5.2.x:** doplňky k hotové části fáze, které nechceme zařadit až za další část plánu, dostanou
  **čtvrté číslo** (V3.5.2.1 – úpravy z aplikace do seedu, V3.5.2.2 – quality of life, V3.5.2.3 – hlídání
  nových dílů; V3.6.1.1 – úprava křivky úrovní).
- **Výjimka V4.1:** mobil ve dvou částech **V4.1.1–V4.1.2** (třetí číslo = část fáze, jako u V4.3);
  **V4.1.3** = komunita (zařazená před jazyky, aby se nové texty překládaly jen jednou).
- **Výjimka V4.2:** jazyky ve dvou částech – **V4.2.1** texty rozhraní, **V4.2.2** přeložená data (filmy,
  kolekce, kategorie, patička).
- **Výjimka V4.3:** velké doplnění filmů je rozdělené na **V4.3.1–V4.3.8** (třetí číslo = část fáze, jako
  u V3.0); případné opravy dostanou čtvrté číslo (V4.3.1.1…).
- **V3.6.3** – jen plán a dokumentace (rozplánování kapitoly 4), aplikace beze změny.
- **V3.6.4** – oprava výkonu přehledu pro přihlášené (patch k V3.6.2).
- **V4.0.1** – rozložení stránky Settings na širší obrazovce (patch k V4.0).
- **V4.4.6.1** – agenti a vyhrazená slova v nickách (doplněk k V4.4.6, čtvrté číslo jako u V4.3.1.1).
- **V4.4.6.2** – e-maily v jazyce uživatele (oprava podle zpětné vazby, nečeká na V4.5).
- **V4.4.6.3** – změna e-mailu v Settings (navazuje na šablony z V4.4.6.2).
- **V4.10–V4.12** – po V4.9 pokračuje vedlejší číslo desítkami (V4.10, V4.11…), kapitola 4 končí rozšířením katalogu (V4.12.x).
- Verze a **měsíc poslední aktualizace** jsou v patičce webu (např. „V1.1 · November 2026“). Obojí je v `web/js/config.js` (`APP_VERSION`, `APP_UPDATED` ve tvaru `2026-11` – od V4.2.1 se název měsíce ukáže v jazyce aplikace) – při vydání nové verze se změní tam.
- Při vydání: úprava `config.js`, záznam do `CHANGELOG.md`, commit a **tag verze** (`git tag v1.1`, `git push --tags`). Tagy `faze-N` z verzí V0.x zůstávají, od V1.1 se používají jen tagy `vX.Y`.

### Pořadí kroků při vydání (důležité!)
Web se po pushi nasadí do minuty, takže databáze a funkce musí být připravené **dřív**:
1. **migrace** v SQL Editoru (nové tabulky, sloupce),
2. **Edge Functions** – nasadit nové verze,
3. **import** nových kolekcí (`./scripts/import.sh …`),
4. teprve pak **commit, push a tag** (nasazení webu).

Opačné pořadí ve V1.2 způsobilo chybu „Could not find the table 'public.categories'“ (web byl napřed před databází) a import se starou funkcí, který neuložil kategorie.
- Zpětné přiřazení verzí:

| Verze | Fáze | Tag |
|---|---|---|
| V0.0 | 0 – infrastruktura | `faze-0` |
| V0.1 | 1a, 1b – databáze a data | `faze-1`, `faze-1a` |
| V0.2 | 2, 2b, 2c – web, přihlášení, Google, účty | `faze-2` |
| V0.3 | 3 – univerza a zhlédnutí | `faze-3` |
| V0.4 | 4 – redesign | `faze-4` |
| V0.5 | 5 – admin panel | `faze-5` |
| V0.6 | 6 – řazení a filtr | `faze-6` |
| V0.7 | 7 – watchlist | `faze-7` |
| **V1.0** | 8 – PWA | `faze-8` (+ doplnit `v1.0`) |

## Plán fází

### Verze 0.x a 1.0 (hotovo)

| # | Verze | Fáze | Co přibylo |
|---|---|---|---|
| 0 | V0.0 | Infrastruktura ✅ | repozitář, GitHub Pages, Supabase, TMDB token |
| 1a, 1b | V0.1 | Databáze a data ✅ | tabulky, RLS, keep-alive, Edge Function `tmdb`, 16 univerz z TMDB |
| 2, 2b, 2c | V0.2 | Web a přihlášení ✅ | registrace, přihlášení e-mailem / nickem / Googlem, profil, admin účet, Labyrint |
| 3 | V0.3 | Univerza a zhlédnutí ✅ | přehled s postupem, detail se skupinami, counter +1 / −1 |
| 4 | V0.4 | Redesign ✅ | Chakra Petch, barvy univerz, banner, Up next, Continue watching, světlý / tmavý režim |
| 5 | V0.5 | Admin panel ✅ | univerza, filmy přes hledání v TMDB, uživatelé |
| 6 | V0.6 | Řazení a filtr ✅ | pořadí vydání / příběhu, Unwatched only |
| 7 | V0.7 | Watchlist ✅ | hvězdička ☆, stránka Watchlist |
| 8 | **V1.0** | PWA ✅ | instalace na plochu, ikona, service worker, offline |

### Verze 1.x

| # | Verze | Fáze | Co přibude |
|---|---|---|---|
| 9 | V1.1 | Nová univerza + verze v patičce ✅ | Mad Max, Avatar, Disney, Pixar, DreamWorks; verze v patičce; `CHANGELOG.md` |
| 9.1 | V1.1.1 | Přejmenování ✅ | Universes → **Collections** v celé aplikaci |
| 10 | V1.2 | Kategorie + horory, vlna 1 ✅ | kategorie na přehledu, hororové série, prvních 7 hororových žánrů |
| 11 | V1.3 | Achievementy ✅ | odznaky za filmy, čas, maratony, dokončené kolekce a kategorie |
| 12 | V1.4 | Úrovně a XP ✅ | level a filmový titul z XP (filmy, opakování, kolekce, achievementy), odznak v hlavičce, Level up; Insidious: Out of the Further |
| 13 | V1.5 | Horory, vlna 2 ✅ | dalších 7 žánrů |
| 14 | V1.6 | Vyhledávání ✅ | stránka hledání – filmy a kolekce, i bez diakritiky a podle roku; klávesa / |
| 15 | V1.7 | Horory, vlna 3 ✅ | posledních 7 žánrů + J-Horror |
| 16 | V1.8 | Cesty (paths) ✅ | 6 kurátorských tras krok za krokem s poznámkami, achievement Pathfinder, správa v adminu |
| 17 | V1.9 | Statistiky profilu ✅ | stránka Stats – souhrn, aktivita, nejčastěji viděné, dekády, kategorie, skoro hotové kolekce, zajímavosti |
| 18 | **V2.0** | Sdílení profilu ✅ | veřejný profil (level, achievementy, statistiky), odkaz ke sdílení, hledání lidí – z osobního deníku sociální aplikace |

Hororové vlny se střídají s funkcemi, aby každá verze přinesla něco nového. Později podle chuti: hodnocení a poznámky ke zhlédnutí, vlastní kolekce uživatelů, export / import, české názvy filmů.

### Kapitola V2.x – optimalizace a bezpečnost

| # | Verze | Fáze | Co přibude |
|---|---|---|---|
| 19 | V2.1 | Optimalizace ✅ | plakáty a banner ve správné velikosti, mezipaměť katalogu, detail kolekce jedním dotazem, přednačtení po najetí na kartu |
| 20 | V2.2 | O aplikaci a pravidla ✅ | stránka **About** (co je MMD, kdo ho dělá, TMDB, verze), **kontakt**, nová **patička** (About · Terms · Privacy · Contact · GitHub), **Terms of Service** a **pravidla komunity** (nicky, minimální věk 15 let, právo smazat / přejmenovat účet), souhlas při registraci, aktualizace zásad ochrany soukromí (co se ukládá, admin vidí e-mail, propojení účtů) |
| 21 | V2.3 | Nicky a moderace ✅ | **filtr nicků v databázi** (zakázaná slova česky i anglicky, obcházení typu `f4gg0t` a podtržítek, rezervovaná jména admin / support / moderator), seznam zakázaných slov spravovaný v adminu, **Reset nickname** v adminu, **Delete my account** pro uživatele (Edge Function, právo na výmaz) |
| 22 | V2.4 | E-mail ✅ | **vlastní SMTP** (samostatný Gmail + heslo aplikace), **vlastní vzhled mailů** v designu MMD (potvrzení, obnova hesla, změna e-mailu), po potvrzení hláška a přesměrování na přihlášení, „Please confirm your email“ i u přihlášení nickem, **Resend confirmation** |
| 23 | V2.5 | Hesla ✅ | **Forgot password** (stránka pro nové heslo), **změna hesla v profilu**, přísnější pravidla hesla (délka, povinné znaky) i v Supabase |
| 24 | V2.6 | CAPTCHA ✅ | Cloudflare Turnstile – registrace, přihlášení (i nickem přes funkci `login`), obnova hesla, Resend confirmation, změna hesla; zmínka v zásadách (zpracovává Cloudflare); předvyplnění e-mailu u Forgot password a rámeček s účtem u nového hesla |
| 25 | V2.7 | Optimalizace 2 ✅ | odlehčená knihovna Supabase (−40 %), minifikace JS a CSS při nasazení, písmo Inter bez přednačtení – poslední verze kapitoly |

### Kapitola V3.x – kolekce a nové funkce (plán 6. 11. 2026)

Nejdřív se uklidí a rozšíří to, co už na webu je (V3.0), a teprve podle nového standardu přibydou nové kolekce
(V3.1). Pak funkce jedna po druhé.

| # | Verze | Fáze | Co přibude |
|---|---|---|---|
| 26 | V3.0.1 | Organizace kolekcí 1 – zobrazení ✅ | **tři pohledy na kolekci** (Release / Story / Groups), nové údaje u filmu v kolekci (**skupina** a **popisek**), import + admin panel, hledání najde i skupinu (*Pixar › Cars*), cesty na přehledu níž; ukázková data (MCU podle hrdinů, Star Wars s čísly epizod) |
| 27 | V3.0.2 | Organizace kolekcí 2 – obsah ✅ | Pixar, DreamWorks, Disney, MCU a další série přeskupené podle sérií, popisky (Episode IV, Part 2…), **zrušení kolekce Shrek**, **cesty přepsané na skutečně doporučené pořadí** |
| 28 | V3.1.1 | Kontrola kolekcí ✅ | projít **všechny existující kolekce** a doplnit chybějící filmy (jen filmy, ne seriály), sjednotit série a popisky podle standardu V3.0 |
| 29 | V3.1.2 | Dvouvrstvý filtr ✅ | přehled: 1. **druh** (All / Series / Studios / Genre picks / Paths), 2. **žánr**; Sci-fi & Fantasy rozdělené, nové kategorie Comedy a Crime & Thriller |
| 30 | V3.1.3 | Velká studia ✅ | **Marvel** (všechny filmy podle Marvelu: MCU, X-Men, Sony, před MCU), **DC** (DCEU, DCU, Batman, staří Supermani, Joker…), **Lucasfilm** (Star Wars, Indiana Jones, Willow), **Illumination**, **Laika**, **Aardman** a další – série jako skupiny v By series |
| 31 | V3.1.4 | Žánrové výběry mimo horory ✅ | 8 tematických výběrů po 12–15 filmech (sci-fi, akce, vánoční…), ne obecné „Action“ |
| 32 | V3.1.5 | Nové série ✅ | James Bond, Mission: Impossible, John Wick, Indiana Jones… – podle standardu V3.0 |
| 33 | V3.2 | Hodnocení ✅ | **0,5–5 ★** (po půlhvězdách) u každého filmu, vlastní hodnocení + průměr uživatelů MMD, nejlépe hodnocené ve statistikách |
| 34 | V3.3 | Co dneska? + Coming soon ✅ | panel **What to watch today?** se třemi tipy (watchlist / další v rozkoukané kolekci / něco nového podle oblíbených žánrů) + Shuffle; **Coming soon** – oznámené filmy dole v kolekci (do 5 let dopředu), nepočítají se do postupu |
| 34b | V3.3.1–2 | Stránka Coming soon ✅ | záložka **Coming soon** v menu – všechny chystané filmy po čtvrtletích; hranice 5 let a přepnutí v den premiéry automaticky; chystaný podle data, ne stavu v TMDB (V3.3.2) |
| 35 | V3.4.1 | Přátelé ✅ | vzájemné přátelství (žádost → přijetí), přidání podle nicku, odznak žádostí v hlavičce, záložka **Friends** u profilu; přítel vidí i soukromý profil |
| 36 | V3.4.2 | Porovnání s kamarádem ✅ | společně viděné filmy, co viděl jen jeden z vás, shoda v % a v hodnocení (hodnocení jen u přátel), kolekce vedle sebe, doporučení |
| 37 | V3.5.1 | Požadavky na filmy ✅ | záložka **Requests**: požadavek s více filmy z TMDB, +1 u existujícího požadavku, **My requests** se stavem; admin inbox (přijmout celý / výběr, návrh kolekce podle TMDB); schválené filmy bez kolekce v hledání a na profilu jako *Other movies*; série **Wrong Turn** a **Texas Chainsaw Massacre** |
| 38 | V3.5.2 | Požadavky na kolekce ✅ | požadavek má dva druhy: **Movies** (libovolné filmy) a **Collection** (celá série TMDB – jen její díly, cizí film → „Nuh uh“); admin z něj jedním klikem vytvoří **oficiální kolekci**; návrhy nových kolekcí z běžných požadavků (víc filmů z jedné série); **seed se doplňuje sám** (`sync-seed.sh`) |
| 38a | V3.5.2.1 | Seed bez ruční práce ✅ | do seedu se samy propisují **všechny úpravy z aplikace** (admin panel: přidání, úprava, přesun, odebrání filmu, úprava / nová / smazaná kolekce); nové filmy se řadí **podle data premiéry**; kolekce ze série nabídne přidat díly i do **kolekce studia** (Lethal Weapon → Warner Bros.) |
| 38b | V3.5.2.2 | Quality of life ✅ | **hledání ve všech záložkách admin panelu** (kolekce i podle filmu, uživatelé, zakázaná slova, požadavky); přehled kolekcí **podle abecedy** (nebo nejnovější / můj postup) a **sbalené skupiny** – dvě řady + *Show all* |
| 38c | V3.5.2.3 | Hlídání nových dílů ✅ | kolekce typu série se jednou denně porovnají se sériemi TMDB: chybějící díly v admin panelu (*Add* / *Dismiss*, i do studia), posunuté premiéry se srovnají samy; popisy z TMDB zkrácené na celé věty |
| 39 | V3.5.3 | Vlastní seznamy ✅ | neoficiální kolekce uživatelů **jen z filmů v databázi** (bez požadavku): tlačítko ☰ u filmu, název, popis, 1–3 kategorie, vlastní pořadí, viditelnost soukromá / přátelé / veřejná, záložka *Lists* na profilu, počítadlo zobrazení |
| 40 | V3.5.4 | Komunita ✅ | veřejné seznamy v hledání; sekce **Community** dole na přehledu (top 7 podle zobrazení, řídí se filtry, záložka *Community*); nahlášení a skrytí adminem (záložka *Reports*) |
| 41 | V3.6.1 | Přepracování postupu ✅ | strmější křivka úrovní (100 filmů ≈ úroveň 5, 500 ≈ 10, *Legend* ≈ 3 000+), XP za kolekci podle velikosti (10 XP za film místo pevných 100), vyšší úrovně achievementů (Collector 500/1 000, Screen Time 500/1 000 h, Completionist 50), zápis **„Seen before“ bez data** (počítá se do kolekcí a filmů, ne do Marathonu, sérií dní ani Wrapped) |
| 42 | V3.6.2 | Optimalizace a úklid ✅ | sdílené kousky kódu místo kopií (hvězdička watchlistu, pilulka kolekce, okna, `check()`, volání Edge Functions), úklid `style.css` a nepoužívaného kódu, testy do repozitáře (`tests/`), Lighthouse, rychlejší pravidla RLS a indexy v databázi, kontrast a přístupnost – **poslední krok před V4.0** |

#### Kapitola V3.5 – podrobnosti (plán 8. 11. 2026)

**Požadavky (V3.5.1)**
- Katalog zůstává **kurátorský**: film se do databáze dostane jen přes **schválený požadavek** (nebo import / admin),
  ne tím, že ho někdo zapíše jako viděný.
- Požadavek = **jeden nebo víc filmů** (vybrané hledáním v TMDB přímo ve formuláři) + nepovinná poznámka.
  (Od V3.5.2 i požadavek na celou kolekci – viz níž.)
- Stránka **Requests** v menu (pro přihlášené): hledání v požadavcích; když už film někdo chce, místo nového
  požadavku **+1**; **My requests** se stavem *Pending* / *Added* / *Rejected* – u částečně přijatého po filmech.
- **Admin** přijme celý požadavek nebo jen vybrané filmy; u každého filmu vidí **návrh kolekce** podle série
  a studia v TMDB a zařadí ho jedním klikem (původní nápad „návrhy do kolekcí“ je tak součástí přijímání).
- Schválený film bez kolekce: najde se v hledání, jde zapsat jako viděný / do watchlistu / ohodnotit,
  na profilu a ve statistikách jako **Other movies**; do postupu kolekcí se nepočítá.
- Proti spamu: nejvýš ~5 nevyřízených požadavků na uživatele a 20 filmů v jednom.
- V hledání odkaz „Can't find a movie? Request it“.

**Požadavky na kolekce (V3.5.2)** – změna plánu 8. 11.
- Požadavek má **dva druhy**: **Movies** (jako ve V3.5.1 – různé filmy najednou) a **Collection**.
- **Collection** = filmy **jen z jedné série TMDB** (*belongs_to_collection*). Uživatel vybere jeden film, načte se
  jeho série a do požadavku jdou jen její díly. Zkusí-li přidat film odjinud: **„Nuh uh, buddy!“** – kontroluje to
  web i Edge Function `requests` (obejít to nejde). Aspoň 2 filmy; série, která už v MMD kolekci má, nebo na kterou
  už požadavek čeká, nejde.
- Admin z požadavku na kolekci jedním klikem vytvoří **oficiální kolekci** (název jde upravit, kategorie podle žánrů
  TMDB, barva, pořadí vydání). Když běžné požadavky obsahují **aspoň 2 filmy ze stejné série** bez kolekce, nabídne
  admin panel **Suggested new collections**.
- **Vlastní kolekce uživatelů požadavek nepotřebují** – to jsou vlastní seznamy (V3.5.3).

**Vlastní seznamy (V3.5.3)**
- Jen z filmů, které už jsou v databázi (tlačítko *+ Add to list* u filmu v kolekci, hledání, watchlistu).
- Název, popis, **1–3 kategorie** z našich (kvůli filtru v komunitě), vlastní pořadí.
- Viditelnost **soukromá / přátelé / veřejná**; kdo seznam otevře, vidí v něm **svůj** postup.
- **Počítadlo zobrazení**: jedno na uživatele (nepřihlášený jednou za den), aby si ho autor nenahnal obnovováním.
- Název a popis projdou filtrem zakázaných slov (jako nicky).

**Komunita (V3.5.4)**
- Na hlavní stránce **ne** – veřejné seznamy se najdou přes **hledání**.
- Výjimka: sekce **Community** úplně dole pod Paths – **jedna řada 7 nejoblíbenějších** podle zobrazení.
  Řídí se filtry nahoře: nová záložka **Community** mezi Series / Studios / Genre picks / Paths a žánrové
  kategorie; při *All + All* top 7 celkově.
- Nahlášení nevhodného seznamu, admin ho může skrýt.

#### Kapitola V4.x – přizpůsobení a obsah (plán 7. 11. 2026, upraveno 8., 9. a 14. 11.)
| Fáze | Verze | Název | Obsah |
|---|---|---|---|
| 43 | V4.0 | Nastavení ⚙ ✅ | tlačítko ⚙ místo ☾ v hlavičce s panelem: **režim** Light / Dark / System, **styl** Modern / Paper classic, **barva** Collection colors (dnešní) nebo pevná (mosazná, růžová, modrá, zelená, fialová), drobnosti (výchozí pořadí, hustota seznamu, méně animací); rozdělení **Profil** (achievementy, statistiky, přátelé) × **Nastavení** (účet, heslo, veřejný profil, instalace, smazání účtu, **Sign out** + vzhled) |
| 44a | V4.1.1 | Mobil: základ, přehled a kolekce ✅ | menší vzhled na telefonu (do 599 px), **spodní lišta** (Collections · Search · Soon · Watchlist · Profile), nižší hlavička, „Co dneska?“ jako tři řádky bez plakátu, karty kolekcí 3 na řádek, nižší úvod kolekce, řádek filmu v jednom řádku (~75 px místo 136) |
| 44b | V4.1.2 | Mobil: profil, ostatní stránky a nové nastavení ✅ | sbalitelné achievementy a statistiky (zapamatuje si stav), kompaktní watchlist, hledání, Coming soon, seznamy, přátelé; **nastavení na telefonu jako menu** s rozbalovacími položkami; admin, požadavky a okna na telefonu; kontrola všech obrazovek na 320–390 px |
| 44c | V4.1.3 | Komunita: poctivá zobrazení, trend a sledování seznamů ✅ | počty zobrazení od nuly, řazení komunity podle lidí za 30 dní + sledujících, ☆ Follow u cizích seznamů, Lists → Following s „Updated“ |
| 45a | V4.2.1 | Jazyky: rozhraní ✅ | **angličtina, čeština, němčina, španělština, ukrajinština** (ruština ne) – všechny texty webu, data a čísla podle jazyka, volba v Settings (výchozí podle prohlížeče); admin panel zůstává anglicky |
| 45b | V4.2.2 | Jazyky: data ✅ | **názvy filmů z TMDB** v daném jazyce (import / admin panel, `scripts/translate.sh`), **názvy a popisy kolekcí, kategorie, poznámky cest** a obecné popisky (soubory `catalog.<jazyk>.json`), hledání i podle anglického názvu a v cyrilici, patička v jazyce aplikace |
| 46a | V4.3.1 | Editor a požadavky ✅ | admin: **úpravy kolekce s jedním Save** (změny se sbírají, *Save* / *Discard*, varování při odchodu), **hledání filmu se po přidání nesmaže**; požadavky: uživatel u filmů nastaví **Section / Series / Label a pořadí**, **vlastní kolekce** z libovolných filmů (ne jen jedna série TMDB), **limit 30 filmů** v požadavku (dřív 20) |
| 46b | V4.3.2 | Nástroje + westerny ✅ | admin: **kolekce z osoby** (režisér / herec, i **průnik dvou osob**), **kolekce ze studia / klíčového slova TMDB**, **ukazatel cíle** (např. 1 264 / 2 000); kategorie **Western** 🤠, **Bud Spencer & Terence Hill**, Leone, westernové výběry |
| 46c | V4.3.3 | Požadavky: odpovědi a podobné kolekce ✅ | zamítnutí s **důvodem a poznámkou** pro uživatele, zamítnutý požadavek na kolekci jde **upravit a poslat znovu**, „New answer“; upozornění na **podobnou kolekci**, která už v MMD je (uživatel, admin u požadavku i ve staviteli) |
| 46d | V4.3.4 | Překlady kolekcí a průvodce ✅ | admin: záložka **Translations** – názvy a popisy kolekcí ve 4 jazycích, **kontrola s TMDB** (název série / prvního filmu), *Use* / *Keep ours* / ruční oprava bez nového vydání; nové kolekce ze série TMDB dostanou přeložený název samy; **průvodce pro nováčky** (prohlídka přehledu a tlačítek u filmů) a stránka **Help** |
| 46e | V4.3.5 | Režiséři a klasika ✅ | nový typ kolekce **Director** (záložka *Directors*, achievement **Auteur**), 10 režisérů + Sergio Leone, **Best Picture Winners** (98), Universal Monsters, Hammer, Louis de Funès, Belmondo, cesty Nolan Essentials a Oscar Essentials |
| 46f | V4.3.6 | Série a monstra ✅ | 41 sérií (komedie, akční, sci-fi / fantasy, horory), **Godzilla** (Toho + MonsterVerse), **King Kong**; studia A24, Blumhouse, Amblin, Toho; cesta **Kaiju 101** – bez migrace a změn funkcí |
| 46g | V4.3.7 | Anime a česká klasika ✅ | kategorie **Anime** 🎌 a **Czech & Slovak** 🇨🇿 (jediná migrace – dva řádky v `categories`); režiséři Shinkai, Hosoda, Kon; Evangelion, Ghost in the Shell, Pokémon, Dragon Ball, Detective Conan, Klasika anime, Cartoon Saloon; Slunce, seno…, Básníci, Anděl Páně, Saxána, Svěrákovi, České pohádky, Československá nová vlna; cesty Anime Starter a Czech Classics |
| 46h | V4.3.8 | Žánrové výběry a cesty ✅ | 19 nových žánrových výběrů po 14–17 filmech + cesty Western Starter a Comedy Classics; konec V4.3 – katalog ~2 430 filmů (**cíl 2 000 splněn už ve V4.3.6**) |
| 47 | V4.4 | Výhody za úroveň a odznaky ✅ | s úrovní rostou limity (otevřené požadavky, filmy v požadavku, velikost a počet seznamů) – hlídá je databáze (úroveň spočítaná v SQL stejně jako ve webu); v profilu **Výhody za úroveň**; odznak **Elite** ★ (přiděluje správce) |
| 47a | V4.4.1 | Animáky ✅ | Looney Tunes (i Coyote vs. Acme), Tom a Jerry, Scooby-Doo, Šmoulové, Želvy nindža, SpongeBob, Sonic, Garfield, Alvin, Peanuts, Medvídek Pú; studia DisneyToon, Warner Bros. Animation, Netflix a Nickelodeon; režiséři Don Bluth, Karel Zeman a Jan Švankmajer; Česká animace, oscaroví vítězové za animaci, světová animace, animace pro dospělé, seriály v kině; One Piece, Naruto, My Hero Academia, Demon Slayer, Moderní anime; oprava kolekcí z kontroly seedu – katalog ~2 740 filmů |
| 47b | V4.4.2 | Režiséři, série a výběry ✅ | 16 režisérů (Scorsese, Cameron, Ridley Scott, Coenové, del Toro, Peter Jackson, Raimi, Carpenter, Lynch, Coppola, Bong Joon-ho, Park Chan-wook, P. T. Anderson, Gerwig, Edgar Wright, Forman), 47 sérií (Ocean's, Now You See Me, Hellboy, Addams Family, Highlander, Starship Troopers, Shaft, Herbie, Spy Kids…), studio Neon, výběry Film Noir, Neo-noir, Zlatá palma (od 1990), kultovní filmy, road movies, teen komedie – **katalog přes 3 000 (~3 150)** |
| 47c | V4.4.3 | Velké seznamy a klasici ✅ | **AFI 100** v pořadí žebříčku, všech 70 vítězů **Oscara za mezinárodní film** (se zemí), 14 režisérů: Bergman, Fellini, Tarkovskij, Wong Kar-wai, Ozu, Kieślowski, Almodóvar, Chaplin, Keaton, Wilder, Lumet, Eastwood, Mann, De Palma – katalog ~3 440 |
| 47d | V4.4.4 | Kinematografie zemí a režiséři ✅ | 10 kinematografií zemí jako žánrové výběry (Korea, Itálie, Francie, Indie, Hongkong, Španělsko a Latinská Amerika, Německo, Severské země, Japonsko, Británie) a 40 režisérů (Soderbergh, Spike Lee, Zemeckis, Ron Howard, Boyle, Ritchie, Lanthimos, Linklater, Shyamalan, Tony Scott, Bigelow, John Woo, Besson, von Trier, Haneke, Kore-eda, Zhang Yimou, Ang Lee, Menzel, Chytilová, Lipský, Vorlíček…) – **katalog ~4 000** |
| 47e | V4.4.5 | Coming soon: hledání a filtr ✅ | na stránce Coming soon **hledání** (název, rok, kolekce) a **filtr** jako na přehledu (druh kolekce, žánr) + **jen můj watchlist**; balíčky umí **přidat filmy do existujících kolekcí** (`addFilms`) – 14 chystaných a letos vydaných filmů do kolekcí z V4.4.x |
| 47f | V4.4.6 | Optimalizace rozhraní a rozšíření admin týmu ✅ | **detail filmu** (klik na plakát / název – větší plakát, popis v jazyce aplikace, kolekce, **trailer na YouTube**, TMDB); český film česky (**původní název v původním jazyce**); **admin tým** – vlastník a další správci, **deník správců** (záložka Activity), **návod pro správce** (`docs/admin-guide.md`); přesnější import (hledání podle přesného názvu ±1 rok) a **opravy 19 špatně spárovaných filmů** (`fix` v balíčcích), filmy do správné skupiny (`addFilms` podle roku), import bez dvojí synchronizace seedu; Bud Spencer & Terence Hill sólo, Short Circuit, Hřbitov zvířátek |
| 47f.1 | V4.4.6.1 | Agenti ✅ | správci se v rozhraní jmenují **agenti** (`Agent_A`, `Agent_F`); **vyhrazená slova** v nickách (*admin*, *agent*, *staff*…) – běžný uživatel ne, agent ano, urážky nikdo; vyhrazená slova se nekontrolují v názvech seznamů; přepínání v záložce Nicknames |
| 47f.2 | V4.4.6.2 | E-maily v jazyce uživatele ✅ | ověřovací e-mail, obnova hesla a změna e-mailu v jazyce webu (cs, de, es, uk, jinak en) – jazyk se uloží k účtu při registraci a při změně v Settings, šablony Supabase s větvemi podle `.Data.lang` |
| 47f.3 | V4.4.6.3 | Změna e-mailu ✅ | v Settings změna e-mailu s potvrzením z **nové** schránky a oznámením na starou; účet z Googlu si k nové adrese nastaví i heslo, přihlášení přes Google mu zůstane |
| 48 | V4.5 | Stránka filmu ✅ | každý film má **vlastní stránku** `#/film/<id>` (z okna detailu z V4.4.6): zhlédnutí s daty, +1 / −1, *Seen before*, watchlist, hodnocení, popis, **herci a štáb** z TMDB, žánry, země, trailer, **kolekce, ve kterých film je**; hledání filmu vede na jeho stránku; inspirace rozložením ČSFD, data jen z TMDB |
| 49 | V4.6 | Samostatné filmy a automatické řazení ✅ | film nemusí být v kolekci (schválený požadavek *No collection* – dnes jen v hledání – dostane stránku a je vidět všude); **nový film se sám zařadí** do kolekcí svého režiséra, herců a studia (režisér rovnou, herec a studio jako návrh pro agenty); typ kolekce **Actors**; první vlna samostatných filmů z požadavků |
| 50 | V4.7 | Lepší hledání ✅ | **překlepy a podobné názvy** („Harry Poter“ → *Harry Potter*, „Možná jsi myslel…“) v prohlížeči; **hledání v popisech filmů** (fulltext na serveru, všechny jazyky) – najde slova, ne smysl |
| 51 | V4.8 | Favorites a Naskoč zpět ✅ | ❤ **oblíbené filmy i kolekce** (vidět na veřejném profilu a u přátel); řada **Naskoč zpět** – filmy, které jsi dlouho neviděl, podle bodování (oblíbený film, oblíbená kolekce, kdy naposledy, kolikrát) |
| 52 | V4.9 | Vzhledy ✅ | nové vzhledy **Simple**, **Theater** a **Party** (pořadí Simple, Modern, Paper, Theater, Party), každý ve světlé i tmavé verzi; jen barvy, písmo a ozdoby – rozložení a funkce beze změny; výchozí **Modern tmavý** |
| 53 | V4.10 | Obnova dat z TMDB ✅ | automatická obnova uložených údajů o filmech – TMDB dovoluje mít je uložené **nejvýš 6 měsíců**; hotové nejpozději do konce dubna 2027 |
| 54 | V4.11 | Optimalizace před seriály ✅ | katalog uložený v prohlížeči (stahují se jen změny), soubory webu z mezipaměti s kontrolou verze, rychlejší start a dlouhé kolekce |
| 55a | V4.12.1 | Vánoce, romantika a dramata ✅ | filmy z podnětů, kategorie Romance, 9 nových kolekcí, Vánoce ze 17 na 61 filmů |
| 55b | V4.12.2 | Hromadné doplnění ✅ | nejznámější filmy z TMDB, které v katalogu chybí, samy na pozadí až do **12 000** (bez kolekce, režisérům se zařadí samy), víc chystaných filmů |
| 55c | V4.12.3 | Kolekce z doplněných filmů | co nejvíc: série, herci, sezónní výběry |
| 56 | V5.0 | Nové jméno a doména | univerzální název pro filmy, seriály i knihy, **jedna vlastní doména**, přejmenování všude (repozitář, web, PWA, Google přihlášení, e-maily, Supabase, Turnstile, složky) |
| 57 | V5.x | Yearbook | rok v kostce (dřív *Wrapped*, V4.12) – **poprvé 10. 1. 2028 za rok 2027**, po seriálech; vydat do konce roku 2027 |

#### V4.3 – velké doplnění filmů (plán 9. 11. 2026)
**Cíl:** z dnešních **1 264 filmů na 2 000**, pak dál po 500 (2 500, 3 000…). Rozděleno na **osm částí** (od 18. 11.; od 14. 11. šest) –
nejdřív nástroje, aby přidávání nebyla ruční dřina, pak obsah po tematických balících. Každá část je sama
o sobě hotová a vydaná (migrace → Edge Functions → import → push). Odhad počtu filmů je hrubý (filmy se
mezi kolekcemi opakují – kolekce režiséra sdílí filmy se studii, výběry se sériemi).

| Část | Odhad nových filmů | Katalog po vydání |
|---|---|---|
| V4.3.1 Editor a požadavky | – (nástroje) | 1 264 |
| V4.3.2 Nástroje + westerny | ~120 | ~1 380 |
| V4.3.3 Požadavky: odpovědi a podobné kolekce | – (nástroje) | ~1 380 |
| V4.3.4 Překlady kolekcí a průvodce | – (nástroje) | ~1 460 (filmy přidané přes požadavky) |
| V4.3.5 Režiséři a klasika | ~330 (skutečně) | ~1 790 |
| V4.3.6 Série a monstra | ~240 (skutečně) | ~2 030 – **cíl 2 000 splněn** |
| V4.3.7 Anime a česká klasika | ~190 (skutečně) | ~2 220 |
| V4.3.8 Žánrové výběry a cesty | ~215 (skutečně) | **~2 430** |

**V4.3.1 – Editor a požadavky** (plán 14. 11. 2026 – bez nových filmů, aby se ve zbytku V4.3 dobře přidávalo)
- **Úpravy kolekce s jedním Save:** změny filmů (Section, Series, Label, Story #, Optional, pořadí šipkami,
  obálka, přidání i odebrání filmu) se jen sbírají – upravený řádek se zvýrazní, dole lišta
  „3 neuložené změny · **Save** · Discard“. Save uloží vše najednou (jedna akce Edge Function `admin`),
  teprve pak se stránka obnoví. Odchod s neuloženými změnami se zeptá. Dřív se ukládalo po každém políčku
  a pokaždé se načetla celá stránka.
- **Hledání filmu se po přidání nesmaže:** výsledky zůstanou, u přidaného filmu „✓ Added“ (dřív se panel
  zavřel a hledalo se znovu – např. tři díly The Strangers: Chapter = tři hledání).
- **Požadavek na kolekci s atributy:** uživatel u filmů vyplní Section / Series / Label a pořadí; admin ho při
  schválení dostane předvyplněný a jen doladí. Uživatel i admin používají **stejný editor** (jeden kód).
- **Vlastní kolekce v požadavku** – z libovolných filmů, ne jen dílů jedné série TMDB (např. původní
  The Strangers + trilogie Chapter); schválení je na adminovi.
- **Limit filmů v požadavku 20 → 30** (filmy i kolekce; Edge Function `requests` + web). Kolekce v adminu
  limit nemají, vlastní seznamy zůstávají na 300 (s úrovní porostou ve V4.4).

**V4.3.2 – Nástroje + westerny**
- **Kolekce z osoby** (admin panel): hledání osoby v TMDB → filmografie s filtry (role režie / herec, bez
  dokumentů a krátkých filmů, minimální počet hlasů, od–do roku) → zaškrtnout → kolekce. **Průnik dvou osob**
  = filmy, kde hrají oba (Bud Spencer & Terence Hill). Skupiny se dají pojmenovat (*Together* / sólo).
- **Kolekce ze studia nebo klíčového slova TMDB** (Toho, Hammer, A24…) – stejný výběr se zaškrtáváním,
  řazení podle popularity / roku.
- **Ukazatel cíle** v admin panelu: počet filmů v katalogu a postup k dalšímu cíli (2 000 → 2 500 → …).
- Kategorie **Western** 🤠 (Winnetou se přidá i sem).
- **Bud Spencer & Terence Hill** – jedna kolekce, skupiny *Together* (~17 filmů), *Bud Spencer*, *Terence Hill*
  (známé sólovky: Piedone, My Name Is Nobody…).
- **Sergio Leone** (dolarová trilogie, Once Upon a Time in the West…), Django, Magnificent Seven.
- Výběry **Western Classics**, **Spaghetti Western**, **Modern Westerns** (Unforgiven, The Hateful Eight…).

**V4.3.3 – Požadavky: odpovědi a podobné kolekce** (přidáno 18. 11. 2026 na Adamův návrh, obsah se posunul o jednu)
- Zamítnutí s **důvodem** (výběr) a **poznámkou** správce – uživatel vidí proč; zamítnutý požadavek na kolekci
  jde upravit a poslat znovu.
- **Podobná kolekce už v MMD** – upozornění při skládání požadavku, u požadavku v adminu i ve staviteli.

**V4.3.4 – Překlady kolekcí a průvodce** (přidáno 18. 11. 2026 – kamarád při testování našel špatný český název kolekce)
- Kontrola názvů kolekcí proti TMDB a opravy překladů přímo v admin panelu (bez nového vydání).
- Průvodce pro nováčky (prohlídka, co dělá které tlačítko) a stránka nápovědy s pravidly.

**V4.3.5 – Režiséři a klasika**
- Nový typ kolekce **Director** – záložka *Directors* na přehledu vedle Series / Studios / Genre picks / Paths,
  filmy po desetiletích; odznak na kartě jako u cest. Návrh: achievement **Auteur** (dokončené kolekce
  režisérů, úrovně 1 / 3 / 5).
- **Nolan, Tarantino, Kubrick, Hitchcock, Spielberg, Burton, Wes Anderson, Fincher, Villeneuve, Kurosawa.**
- **Best Picture Winners** – všichni vítězové Oscara za nejlepší film (skoro 100), skupiny po desetiletích.
- Studia **Universal Monsters** (Dracula, Frankenstein, The Mummy, The Wolf Man… a pokračování) a **Hammer Films**.
- **Louis de Funès** (Četníci ze Saint-Tropez, Fantomas) a **Jean-Paul Belmondo**.
- Cesty **Nolan in Order** a **Oscar Essentials** (nakonec *Nolan Essentials* – viz fáze 46e).

**V4.3.6 – Série a monstra** (pozn. 18. 11.: Scary Movie, Hellraiser, The Exorcist, The Omen, [REC], Riddick a
Pacific Rim mezitím přidal kamarád přes požadavky – z balíčku vypadnou, místo nich jiné série)
- **Komedie:** Police Academy, The Naked Gun, Hot Shots!, Scary Movie, Austin Powers, American Pie, Home Alone,
  Night at the Museum, Rush Hour, Bad Boys, Beverly Hills Cop, The Hangover.
- **Akční:** The Expendables, Taken, The Transporter, The Equalizer, Underworld, Riddick, Ip Man,
  Olympus Has Fallen, Dirty Harry, Death Wish.
- **Sci-fi a fantasy:** Dune, Tron, The Chronicles of Narnia, Divergent, Pacific Rim, Mortal Kombat,
  The Mummy + The Scorpion King, Cloverfield, A Quiet Place, Tremors, Jaws.
- **Horory:** Child's Play, Hellraiser, Paranormal Activity, The Exorcist, Evil Dead, Candyman, The Omen,
  Poltergeist, Hostel, Jeepers Creepers, 28 Days / Years Later, Romerova „Dead“ série, [REC], Phantasm,
  Hannibal Lecter.
- **Monstra:** **Godzilla** (japonské filmy Toho + MonsterVerse), **King Kong**.
- Studia **A24** (výběr), **Blumhouse**, **Amblin**, **Toho**.
- Cesta **Kaiju 101**.

**V4.3.7 – Anime a česká klasika** (až po V4.2 – české názvy filmů už budou v aplikaci)
- Kategorie **Anime** 🎌 (Studio Ghibli se přidá i sem) a **Czech & Slovak** 🇨🇿.
- **Anime:** Makoto Shinkai, Mamoru Hosoda, Satoshi Kon, Evangelion, Akira, Ghost in the Shell;
  na objem **Pokémon**, **Dragon Ball**, **Detective Conan**. Studio **Cartoon Saloon**.
- **Česká klasika:** Slunce, seno… (3), Básníci (6), Anděl Páně (2), výběr **České pohádky**, filmy Svěráků.
- Cesty **Anime Starter** a **Czech Classics**.

**V4.3.8 – Žánrové výběry a cesty** (na konec – výběry pak sáhnou i po filmech z předchozích částí)
- Výběry: 90s Action, Disaster, Sports, Musicals, Biopics, Mafia & Gangster, Prison, Courtroom, Spy (mimo
  Bonda), Survival, Post-apocalyptic, Alien Invasion, AI & Robots, Sword & Sandal, Rom-com, Coming of Age,
  Spoof & Parody, Buddy Cop, Dog Movies.
- Cesty **Western Starter** a **Comedy Classics**.
- Kontrola cíle: **2 000 filmů** (ukazatel z V4.3.2), další cíl 2 500 už jako průběžné doplňování přes
  požadavky a nástroje z V4.3.2.

#### V4.4.1–V4.4.4 – další doplnění filmů (plán 18. 11. 2026)
**Cíl:** z ~2 440 filmů na **3 000**, pak na **4 000** – před Wrapped (V4.5) a optimalizací (V4.6), aby se
optimalizovalo na katalogu, jaký opravdu bude. Stejný postup jako ve V4.3: balíčky `add-pack` bez migrací,
kde to jde; každá část je hotová a vydaná zvlášť.

| Část | Odhad nových filmů | Katalog po vydání |
|---|---|---|
| V4.4.1 Animáky | ~295 (skutečně) | ~2 740 |
| V4.4.2 Režiséři, série a výběry | ~410 (skutečně) | **~3 150 – cíl 3 000 splněn** |
| V4.4.3 Velké seznamy a klasici (AFI 100, mezinárodní Oscar, 14 režisérů) | ~285 (skutečně) | ~3 440 |
| V4.4.4 Kinematografie zemí a režiséři | ~575 (skutečně) | **~4 000 – cíl splněn** |

#### V4.4 – výhody za úroveň a odznaky (plán 14. 11. 2026)
- **Výhody za úroveň** – s úrovní rostou limity. Návrh (doladí se před začátkem verze):

  | Úroveň | Otevřené požadavky | Filmů v požadavku | Filmů v seznamu | Seznamů |
  |---|---|---|---|---|
  | 1 Extra | 5 | 30 | 300 | 50 |
  | 5 Stunt Double | 6 | 30 | 400 | 50 |
  | 10 Lead Actor | 7 | 40 | 500 | 60 |
  | 16 Producer | 8 | 40 | 600 | 70 |
  | 20 Studio Head | 9 | 50 | 800 | 80 |
  | 25 Legend | 10 | 50 | 1 000 | 100 |

  Dnešní limity se nikomu nesníží (úroveň 1 = dnešní stav + 30 filmů z V4.3.1).
- **Úroveň musí znát i databáze** – limity hlídá server (Edge Function `requests`, pravidla seznamů), ne
  prohlížeč. Úroveň se dnes počítá jen v prohlížeči (`achievements.js`) → výpočet XP i v SQL (funkce
  `user_level`) a test v `tests/`, že JS a SQL dávají stejný výsledek.
- V profilu **„Co odemkne další úroveň“** – motivace k dalšímu XP; u limitu hláška s úrovní, která ho zvedne.
- **Odznak Elite** – jen ozdoba („já ho mám, ty ne“): štítek u nicku v profilu, mezi přáteli, u autora
  komunitních seznamů a v hlavičce; přiděluje a odebírá jen admin (karta *Users* v admin panelu), uživatel
  si ho sám nastavit nemůže. Ukládá se obecně (odznaky uživatele), aby šly později přidat další.

#### V4.4.6.2–V5.0 – stránka filmu, samostatné filmy, hledání, oblíbené, vzhledy, nové jméno (plán 23.–24. 12. 2026)
Podněty od uživatelů a agentů: web je postavený na kolekcích, takže film mimo kolekci nemá kde být a deník
filmů je nepřehledný; chybí jednotlivé filmy (hlavně menší a nezávislé); kolekce podle herců; časem seriály
a knihy; ověřovací e-mail jen anglicky. Pořadí: hned oprava e-mailů, pak stránka filmu (na ní stojí
všechno další), samostatné filmy, lepší hledání, oblíbené, vzhledy, drobnosti a výkon, nakonec nové jméno
před seriály.

**V4.4.6.2 – E-maily v jazyce uživatele** ✅ (hotovo, změny proti plánu ve *Fázi 47f.2*)
- Registrace uloží jazyk webu k účtu (`signUp` → `options.data.lang`); změna jazyka v Settings ho přepíše
  (`auth.updateUser({ data: { lang } })`, jen přihlášenému).
- Šablony v Supabase (Authentication → Email Templates: potvrzení registrace, obnova hesla, změna e-mailu)
  s větvemi `{{ if eq .Data.lang "cs" }}…{{ else if eq .Data.lang "de" }}…{{ else }}…{{ end }}` (angličtina
  ve větvi `else`; Go šablony, `.Data` = `user_metadata` – ověřeno v dokumentaci Supabase). Texty šablon v repozitáři (`supabase/email-templates/`),
  do Supabase se vkládají ručně.
- Staré účty jazyk uložený nemají → angličtina, dokud nezmění jazyk v Settings. Předmět e-mailu: ověřit,
  jestli umí podmínky; jinak dvojjazyčný. Přihlášení přes Google tyhle e-maily neposílá.

**V4.5 – Stránka filmu** ✅ (hotovo, podrobnosti ve *Fázi 48*)
- Adresa `#/film/<tmdb_id>`; okno detailu z V4.4.6 zůstane jako rychlý náhled s odkazem *Celá stránka*.
- Nahoře záběr z filmu, plakát, název (přeložený i původní), rok, délka, žánry, země, režie.
- **Můj film:** počet zhlédnutí a jejich data (přidat / odebrat, datum), *Seen before*, watchlist, hodnocení,
  průměr uživatelů MMD.
- **Popis** v jazyce aplikace, **trailer**, **herci** (hlavní role s fotkami, *Zobrazit vše*) a **štáb**
  (režie, scénář, hudba, kamera) – z TMDB `credits`, uložené v databázi (načtou se při prvním otevření, jako trailer).
- **Kolekce, ve kterých film je** (dole), odkaz na kolekci režiséra / herce, pokud existuje.
- Hledání: klik na film vede na jeho stránku (ne do kolekce); odkazy na film z kolekcí, watchlistu, Coming
  soon, profilu a seznamů.
- ČSFD jen jako inspirace rozložení – texty, hodnocení ani fotky z ČSFD se nepřebírají (autorská práva),
  data jsou z TMDB s uvedením zdroje.

**V4.6 – Samostatné filmy a automatické řazení** ✅ (hotovo, podrobnosti a odchylky od plánu ve *Fázi 49*)
- **Film bez kolekce** je plnohodnotný: má stránku, je vidět i mimo hledání (watchlist, profil, statistiky,
  Coming soon). Schválený požadavek s volbou *No collection* takový film vytvoří už dnes, web ho ale ukáže
  jen v hledání (štítek *Other movie*, od V3.5.1).
- **Automatické řazení do kolekcí osob a studií:** kolekce typu Director / Actors / Studio si pamatuje svůj
  zdroj v TMDB (osoba + role, nebo společnost; nové sloupce u `universes`, stavitel z V4.3.2 je vyplní sám,
  u stávajících ~120 kolekcí se doplní jednorázovým skriptem s kontrolou). Když film přibude do MMD
  (požadavek, admin panel, balíček), server přečte jeho `credits` a produkční společnosti a:
  - **režisér** → film se rovnou přidá do kolekce režiséra, do správné dekády podle roku;
  - **herec** (jen hlavní role) a **studio** → návrh v admin panelu (*New movies for your collections*,
    jako dnešní *New movies in your series*) s jedním kliknutím *Add*, protože vedlejší role, cameo
    a distributoři by kolekce zaplevelili; u kolekce půjde přepnout na „přidávat rovnou“.
  - Série, žánrové výběry a cesty zůstávají ruční (jsou to výběry, ne úplné seznamy). Kategorie patří
    kolekcím, ne filmům – film sám dostane jen žánry z TMDB na své stránce.
  - Změny z aplikace se propíšou do seedu jako dnes (`sync-seed`).
- Typ kolekce **Actors** (záložka na přehledu, achievement) – stavitel umí osobu s rolí *Acting* už od V4.3.2.
- **První vlna samostatných filmů:** čekající požadavky uživatelů (i menší a nezávislé filmy – podmínkou je
  jen záznam na TMDB), nevydané filmy rovnou do Coming soon.

**V4.7 – Lepší hledání** ✅ (hotovo, podrobnosti a odchylky od plánu ve *Fázi 50*)
- **Překlepy a podobné názvy** – v prohlížeči nad dnešním indexem (`web/js/search.js`): podobnost slov
  (trigramy / vzdálenost úprav) nad normalizovanými názvy, přesné shody nahoře, podobné pod nimi jako
  „Možná jsi myslel…“. Bez serveru a bez placených služeb.
- **Hledání v popisech** – na serveru (popisy do prohlížeče stahovat nejde, katalog by narostl o megabajty):
  funkce v PostgreSQL s fulltextem nad `films.overview` (angličtina se skloňováním) a `film_translations.overview`
  (ostatní jazyky bez skloňování, bez diakritiky – `unaccent`), index GIN, výsledky v oddílu „Nalezeno
  v popisu“. Hledá **slova, ne smysl**: „pes v divočině“ najde popisy se slovy *pes* a *divočina*, v češtině
  ale „pes“ nenajde „psa“.
- AI hledání (podle obrázku, hlášky, zvuku) **odloženo** – stojí peníze za každý dotaz, vrátí se k němu,
  až bude jasné, jak se platí.

**V4.8 – Favorites a Naskoč zpět** ✅ (hotovo, podrobnosti a odchylky od plánu ve *Fázi 51*)
- ❤ u filmu (stránka filmu, detail, řádek v kolekci) i u kolekce; přehled **Favorites** v profilu.
  Nová tabulka (uživatel + film nebo kolekce), RLS: zapisuje jen majitel, číst smí on, přátelé a všichni
  u veřejného profilu (jako dnes zhlédnutí). Favorites i v porovnání s přítelem. Limit zatím žádný.
- **Naskoč zpět** (jako „Jump back in“ na Spotify) – řada pod „Co dneska?“, 1–3 filmy. Bodování
  (čistá logika `web/js/jump-back.js` + testy, konstanty na jednom místě, ať jdou doladit):

  | Atribut | Body |
  |---|---|
  | film ve Favorites | 4 |
  | film je v některé oblíbené kolekci (jednou, i když je ve víc) | 2 |
  | naposledy viděn | **1 bod za každého celého půl roku**, nejvýš 11: do 6 měsíců 0 · 6–12 měsíců 1 · 1–1,5 roku 2 · 1,5–2 roky 3 · 2–2,5 roku 4 · … · 5,5 roku a víc 11 |
  | kolikrát viděn | 1× 3 · 2× 2,5 · 3× 2 · 4× 1,5 · 5× 1 · 6× a víc 0 |

  - Film se ukáže od **11 bodů**. Hodnocení se nepočítá (spousta lidí nehodnotí).
  - Kdy se film vrátí: oblíbený film v oblíbené kolekci viděný 1× → po **1 roce** (4 + 2 + 2 + 3);
    jen oblíbený film 1× → po **2 letech** (4 + 4 + 3); neoblíbený 1× → po **4 letech** (8 + 3);
    neoblíbený viděný 6× a víc → po **5,5 roku** (11 + 0) – i hodně viděný film se jednou vrátí, ale
    nebude se opakovat pořád dokola.
  - Film jen „Seen before“ (bez skutečného data) = jako „2 roky“ (4 body).
  - Víc filmů nad hranicí → každý den se losuje, víc bodů = větší šance (střídá se). Tlačítko **Teď ne**
    schová film na 30 dní (uložené k účtu). Nevydané filmy ne.

**V4.9 – Vzhledy** ✅ (hotovo, podrobnosti a odchylky od plánu ve *Fázi 52*)
- Pořadí v Settings: **Simple, Modern, Paper, Theater, Party**. Nové tři – každý **světlý i tmavý**.
- **Jen vzhled:** barvy, písmo, ozdoby, nanejvýš drobně jiné velikosti. Rozložení, tlačítka, kolekce,
  řazení a funkce beze změny (proměnné CSS nad stejnou stránkou, `data-style` jako dnes Paper).
- **Simple** – čistý minimalistický: neutrální barvy, systémové písmo, bez stínů a ozdob.
- **Theater** – mix divadla a multikina: světlá verze klasické divadlo / kino (slonová kost, sametově
  červená, zlatá), tmavá verze moderní multikino (tmavé „hvězdné nebe“, modrofialový nádech). **Stejné
  akcenty v obou** (červená + zlatá), ať barevnost při přepnutí neskáče; tečkované „žárovky“ u nadpisů
  a aktivní záložky, úzké kinové písmo velkými písmeny u nadpisů.
- **Party** – hravý, barevný (inspirace Dáme párty): stejné syté barvy (fialová, oranžová, červená,
  růžová, žlutá, modrá) ve světlé i tmavé verzi, mění se jen pozadí; kulaté tučné písmo, „vystouplá“
  tlačítka se spodním okrajem, štítky jako nálepky, přerušované rámečky, decentní konfety. Animace
  ustoupí omezeným animacím.
- Písma s licencí OFL, uložená na webu (jako Inter a Chakra Petch). Žádná kopie cizího webu 1:1.
- **Výchozí: Modern tmavý** (`DEFAULT_SETTINGS.mode = "dark"`; nastavení je v prohlížeči, takže kdo si
  režim už vybral, tomu zůstane).
- **Kontroly:** automatický test kontrastu textu a tlačítek (WCAG AA) pro všech 10 kombinací (5 vzhledů ×
  světlá / tmavá) i s barvou kolekce jako akcentem; screenshoty hlavních obrazovek na 320 a 1280 px ve
  všech kombinacích.
- Zavrženo: vzhled podle oblíbené série (logo, písmo a postavy chrání ochranné známky a autorská práva),
  odemykání vzhledů úrovní – všechny vzhledy má každý hned.

**V4.10 – Obnova dat z TMDB** ✅ (hotovo, podrobnosti ve *Fázi 53*)
- Podmínky TMDB (oddíl 1.C) zakazují mít údaje uložené déle než 6 měsíců bez obnovení. Obsazení (`film_details`) se
  obnovuje, ale názvy, popisy, plakáty a překlady (`films`, `film_translations`) dnes jen při importu.
- Nejstarší údaje jsou z listopadu 2026, automatická obnova proto musí běžet nejpozději do konce dubna 2027.

**V4.11 – Optimalizace před seriály** ✅ (hotovo, podrobnosti ve *Fázi 54*)

**V4.12.x – Katalog na 12 000 filmů** (plán 25. 12. 2026)
- **Cíl:** z ~4 250 filmů na **12 000** (původně 10 000), strop hromadného doplnění **16 000**, až potom V5.0. Tři části schválené 25. 12. 2026: **V4.12.1** výběry balíčkem ✅ (*Fáze 55a*),
  **V4.12.2** hromadné doplnění z TMDB na pozadí ✅ (*Fáze 55b*), **V4.12.3** co nejvíc nových kolekcí.
- **V4.12.3 – nápady:** série podle `films.tmdb_collection_id` (aspoň 3 filmy a kolekce ještě není), herci, sezónní výběry
  (Halloween, Valentýn, Velikonoce, léto…), projít návrhy studií. Začít, až doplňování doběhne.
- **Filmy z podnětů** (všechny jsou ve V4.12.1): The Nutcracker and the Mouse King (2004), Watership Down,
  Malèna (2000), American Psycho (2000), Piggy (2022), The Fallout (2021), The Notebook, Bridge to Terabithia (2007),
  Hundreds of Beavers, Snack Shack (2024), Life as a House (2001), Život k sežrání (2024), Backrooms (2026),
  Obsession (2026 – ne film z roku 1976, ten v katalogu je), Iron Lung (2026). Dál filmy Jack Reacher
  (seriál až ve V5.x) a chystaný hraný film The Legend of Zelda.

**V5.0 – Nové jméno a doména**
- Univerzální název (filmy, seriály, knihy) s **jednou doménou**, sekce jako podstránky – ne tři domény
  pro *movie / series / book diary*. Před koupí ověřit doménu, ochrannou známku a obchody s aplikacemi.
- Přejmenovat: repozitář na GitHubu (staré odkazy přesměruje sám), vlastní doména na Pages, Supabase Auth
  (Site URL, adresy pro přesměrování), Google přihlášení (povolené adresy, název na obrazovce souhlasu),
  Turnstile (povolené domény), odesílatel a šablony e-mailů, PWA (název, ikony), service worker, klíče
  v `localStorage`, dokumentace, složky v PC. Projekt v Supabase jde jen přejmenovat, adresa API zůstane.
- Na nové doméně se všichni jednou znovu přihlásí (přihlášení je vázané na adresu webu); data účtů zůstanou.

**Kapitola V5.x – seriály** (jen seriály): TMDB má seriály, řady i epizody se stejným klíčem; sledování po epizodách,
řady jako skupiny, běžící seriály „čeká na novou řadu“. Nápady: Reacher (seriál i filmy).

**Yearbook (V5.x, po seriálech)** – pravidla schválená 25. 12. 2026
- **Počítá se celý kalendářní rok** (1. 1.–31. 12.) a odemkne se sám **10. ledna** dalšího roku; dny předtím web připomene
  doplnění chybějících zápisů. **Poprvé 10. 1. 2028 za rok 2027**, rok 2026 se vynechá.
- **Jeden společný** pro filmy, seriály i knihy; obor pod hranicí (třeba jedna kniha za rok) se neukáže.
- **Obsah:** celkový čas, nově viděné filmy, 5 nejčastějších žánrů, režisérů, herců a známých studií, film roku
  a 5 nejlépe hodnocených, nejnabitější měsíc a den, souhrnný obrázek ke sdílení (bez plakátů). Opakovaně viděný film
  jen u toho, kdo nějaký má.
- **Nepočítá se** „Viděno dřív“ ani den s víc než 24 hodinami filmů (zpětné doplňování).
- **Žádná zvláštní vydání** (Halloween, Vánoce).
- Data se sbírají už teď (datum zhlédnutí, hodnocení, oblíbené); počítá se v prohlížeči, databáze se nemění.
  Agenti uvidí náhled předem.

**Kapitola V6 – knihy (nápad):** jiný zdroj dat (TMDB knihy nemá – např. Open Library), vlastní datový model;
až po seriálech.

#### Rozhodnutí k plánu (23. 12. 2026)
- **Stránka filmu před vším ostatním** – samostatné filmy, automatické řazení i hledání potřebují místo,
  kde film „bydlí“, když není v kolekci.
- **Režisér automaticky, herec a studio jako návrh** – režie je jednoznačná, u herců a studií by se do
  kolekcí dostávaly vedlejší role, cameo a distributoři.
- **Žánrové výběry a série zůstávají ruční** – výběr 15 nejlepších není „všechno s žánrem horor“.
- **25. 12.: Yearbook místo Wrapped** – *Wrapped* patří Spotify a nové jméno sedí i k seriálům a knihám. Přesunutý za seriály
  (jinak by skoro rok ležel schovaný a předělával se). Zvažovaný konec v listopadu jako u Spotify vlastník zavrhl:
  vánoční filmy k roku patří.
- **25. 12.: nejdřív 10 000 filmů (upřesněno na 12 000), pak V5.0** – jméno se mezitím vymyslí.
- ~~Wrapped až na konec kapitoly 4 (V4.12)~~ (změněno 25. 12.) – poprvé poběží v prosinci 2027, nespěchá; dřív přijde to, co lidé chtějí teď.
- **Jedno jméno a jedna doména, až před seriály** – přejmenování se dělá jednou; s doménou a před novou
  sekcí, aby se adresy neměnily dvakrát.
- **Seriály před knihami** – seriály stojí na stejném zdroji (TMDB) a na stejném modelu sledování.
- **24. 12.: AI hledání odloženo** – každý dotaz stojí peníze; místo něj levné vylepšení klasického
  hledání (překlepy, popisy) jako V4.7.
- **24. 12.: Favorites jako základ, ne vzhled podle série** – oblíbené se hodí v profilu, u přátel,
  v Naskoč zpět i ve Wrapped; vzhled podle série by narazil na ochranné známky.
- **24. 12.: vzhledy jen vizuálně** – stejné rozložení znamená, že nový vzhled nic nerozbije a dá se
  udržovat; pět vzhledů × světlý / tmavý hlídají automatické kontroly kontrastu.
- **24. 12.: Naskoč zpět podle bodů, ne podle hodnocení** – oblíbený film dostane výhodu, ale ne jistotu
  (hranice 11); čím častěji viděný, tím méně bodů, aby se neopakoval pořád stejný film. Čas přidává bod
  každého půl roku až do 11, takže se po 5,5 roku vrátí i často viděný neoblíbený film.
- **24. 12.: e-maily v jazyce hned (V4.4.6.2)** – malá oprava podle zpětné vazby, nečeká na velkou verzi.
- **Další práce v Claude Code** – předávací soubor `HANDOFF.md` (stav a další krok) a trvalá pravidla
  v `CLAUDE.md`; oba bez hesel a klíčů (repozitář je veřejný).

**Později / nápady:** export / import; nastavení uložené k účtu (stejný vzhled na všech zařízeních).

#### Rozhodnutí k plánu (7.–14. 11. 2026)
- **Wrapped z V3.6 do kapitoly 4** – teď by nic důležitého neřešil; V3.6 místo něj úklid kódu.
- **Nová kapitola V4 = přizpůsobení** (nastavení, mobil, jazyky, Wrapped), **kapitola V5 = jen seriály**.
- **9. 11.: V4.3 = velké doplnění filmů** (cíl 2 000, pak po 500), Wrapped se posouvá za ni a před seriály
  přibude **optimalizace** (katalog bude o dost větší).
- **9. 11.: V4.3 v několika částech** (od 14. 11. V4.3.1–V4.3.6) – obsahu je na čtyři části moc (jen série a režiséři
  jsou stovky filmů) a nástroje musí být první, jinak by se kolekce z osob a studií skládaly ručně po filmech.
- **Nástroje před obsahem** – kolekce z osoby / studia / klíčového slova se použijí i po V4.3 (požadavky,
  další cíle 2 500, 3 000…).
- **Anime a česká klasika až po jazycích (V4.2)** – české filmy pod anglickými názvy by vypadaly divně.
- **Žánrové výběry na konec** – čím větší katalog, tím víc filmů výběry využijí a tím míň nových se přidává
  jen kvůli nim.
- **14. 11.: editor a požadavky jako V4.3.1** (V4.3 má šest částí) – ve V4.3 se bude v adminu upravovat
  nejvíc, jedno Save a hledání, které se nesmaže, ušetří nejvíc práce právě tam.
- **14. 11.: výhody za úroveň a Elite jako V4.4** – po V4.3 je v katalogu dost filmů, aby šlo vyšší úrovně
  reálně získat; navazují na požadavky z V4.3.1. Wrapped → **V4.5**, optimalizace → **V4.6**.
- **18. 11.: odpovědi na požadavky a podobné kolekce jako V4.3.3** (V4.3 má sedm částí) – před velkým
  přidáváním obsahu přijde víc požadavků a duplicit; režiséři a další obsah se posunuli o jednu (V4.3.4–V4.3.7).
- **18. 11.: překlady kolekcí a průvodce jako V4.3.4** (V4.3 má osm částí) – obojí se hodí dřív, než přibude
  hodně filmů a nových lidí; obsah se posunul ještě o jednu (V4.3.5–V4.3.8). Katalog mezitím narostl přes
  požadavky na ~1 460 filmů.
- **18. 11.: před Wrapped ještě filmy (V4.4.1–V4.4.4)** – cíl 3 000, pak 4 000. Wrapped poprvé poběží až
  v prosinci 2027, takže nespěchá; optimalizace (V4.6) má smysl dělat až na katalogu v konečné velikosti.
- **Rychlost hlídá V4.6** – po V4.3 bude katalog skoro dvakrát větší (hledání, přehled, import).
- **V3.5 = obsah od uživatelů** ve třech krocích, které na sebe navazují: bez požadavků nepřibudou filmy, bez
  seznamů není co ukazovat v komunitě.
- **Katalog kurátorský** (film jen přes schválený požadavek) a **seznamy jen z filmů v databázi** – kvalita
  zůstává pod kontrolou, admin schvaluje jedním klikem.
- **Levelování bylo moc snadné** (100 filmů ≈ úroveň 7: mírná křivka, malé kolekce za plných 100 XP, doplňování
  starých filmů nafukuje Marathon a Screen Time) – přepracování ve V3.6.1. XP se počítají ze zhlédnutí, takže
  nová pravidla platí zpětně pro všechny (úrovně po změně klesnou).
- **Optimalizace až jako poslední verze kapitoly 3 (V3.6.2)** – uklidí i kód z přepracování postupu a před V4.0
  bude kód v nejlepším stavu (prohozeno 8. 11.).
- **Plán a dokumentace se dál nevydávají zvlášť** – změny plánu jdou s nejbližší verzí.
- **Seed bez ruční práce (8. 11.)** – i úpravy z admin panelu se mají do seedu dostat samy (V3.5.2.1); hlídání
  nových dílů sérií jako bonus (V3.5.2.3).
- **Quality of life (8. 11.)** – kolekcí přibývá: hledání v admin panelu, řazení podle abecedy a kratší přehled
  (V3.5.2.2); hlídání nových dílů se posouvá na V3.5.2.3.
- **Požadavky rozdělené na filmy a kolekce (8. 11.)** – nová V3.5.2 *Požadavky na kolekce*; vlastní seznamy se
  posouvají na V3.5.3 a komunita na V3.5.4 (čísla fází od 39 o jednu výš).

#### Pravidla řazení kolekcí (od V3.0)
- **Release** (rok vydání) má **každá** kolekce a je **výchozí všude** – série, studia, žánry. Pokud má kolekce
  oddíly v čase (MCU Phase 1–6, Disney Golden Age / Renaissance…), ukazují se v tomto pohledu jako nadpisy.
- **Story** (pořadí v příběhu) jen tam, kde ho filmy mají vyplněné (Star Wars, MCU, X-Men…).
- **Groups** (po sériích) jen tam, kde mají filmy skupinu – např. MCU: Iron Man → Hulk → Captain America → Thor…;
  Pixar: Toy Story → Cars → The Incredibles…; uvnitř skupiny podle roku. Skupiny jdou v pořadí prvního filmu,
  filmy bez skupiny na konec (*Standalone / Originals*).
- Přepínač ukazuje jen pohledy, které daná kolekce má (Avatar = jen Release). Zvolený pohled si web pamatuje;
  když ho další kolekce nemá, ukáže Release.
- **Cesty (paths)** mají dál jen svoje pevné pořadí kroků – to je jejich smysl.

#### Rozhodnutí pro V3.x
- **Film může být ve více kolekcích** a zhlédnutí se počítá všude → studio se skupinami nevylučuje samostatnou
  sérii. Samostatná kolekce má smysl tam, kde série přesahuje jedno studio nebo je opravdu velká (MCU, Star Wars).
- **Shrek jako samostatná kolekce se ruší** – nahradí ho skupina *Shrek* v DreamWorks. Zhlédnutí zůstanou
  (patří k filmu, ne ke kolekci); počet dokončených kolekcí se může o jednu snížit.
- **Disney** zůstává v pohledu Release po érách a navíc dostane Groups podle sérií (Frozen, Zootopia, Moana, Wreck-It Ralph…).
- ~~Studio Marvel se nedělá~~ → **změna 6. 11.:** studio **Marvel** ano, ale jako *všechny filmy podle Marvelu*
  (MCU, X-Men, Spider-Man od Sony, filmy před MCU) – tím není kopií MCU a dostane domov i Marvel mimo MCU.
  Stejně tak DC, Lucasfilm a další (V3.1.3).
- **Kolekce Spider-Man zůstává** (návrh 6. 11. přesunout Spider-Verse pod MCU zamítnut) – Raimiho, Amazing,
  Spider-Verse ani Venom nejsou MCU (jsou od Sony), MCU je neobsahuje. Shrek se ruší jen proto, že DreamWorks
  obsahuje všechny jeho filmy. Spider-Man má místo toho pohled By series (Raimi / Amazing / MCU / Spider-Verse / Sony).
- **Jen filmy, ne seriály** – She-Hulk, Loki, WandaVision… jsou seriály Disney+, do MMD nepatří. Hulk má v MCU
  opravdu jen jeden vlastní film (The Incredible Hulk); jinak se objevuje v Avengers a dalších.
- **V3.1 rozdělena na dvě vlny** (stejně jako V3.0): nejdřív kontrola a doplnění existujících kolekcí, pak nové.
- **Kolekce od uživatelů zatím ne** – hrozí nesmyslné kolekce (Spider-Man + Shrek + Indiana Jones); případně později
  jako oddělené *neoficiální* kolekce.
- **Hodnocení jen od uživatelů MMD**, žádné přebírání z ČSFD / IMDb.
- Podnět žáka (6. 11.): samotné názvy z TMDB nestačí (u Star Wars je první film jen „Star Wars“) → **popisek**
  u filmu v kolekci (Episode IV, Part 2…).
- Cesty z V1.8 jsou ze 4 ze 6 seřazené jen podle roku vydání (MCU Essentials, Superhero Hall of Fame, Animation
  Essentials, Horror 101) – kód pořadí drží, chyba je v obsahu → přepsat ve V3.0.2.

**Test 5. 11. 2026:** po zapnutí *Confirm email* s výchozí službou Supabase přišel potvrzovací mail i na soukromou adresu
kamaráda (mimo tým projektu) – v rozporu s dokumentací. Nedá se na to spoléhat a limit 2 maily / hod platí dál, proto
vlastní SMTP ve V2.4.

**E-maily (zjištěno 5. 11. 2026, podklad pro V2.4):** výchozí e-mailová služba Supabase od září 2024 posílá **jen na adresy
členů organizace projektu** (ostatní dostanou `email_address_not_authorized`) a nejvýš **2 maily za hodinu** – platí pro
všechny plány, placený Supabase to neřeší. Kontrola člena týmu ignoruje část za `+` (`adiskop987+test@gmail.com` = tým).
Pro skutečné uživatele je nutné **vlastní SMTP**. Bez domény: **samostatný Gmail účet** pro aplikaci + dvoufázové ověření +
**heslo aplikace** (`smtp.gmail.com`, port 465, odesílatel = ten Gmail, limit 500 mailů / den). S doménou později Resend
(3 000 / měsíc). Heslo aplikace patří jen do Supabase a správce hesel. Pozor: hodně nedoručitelných mailů (vymyšlené
adresy) může Gmail účet dočasně zablokovat → CAPTCHA (V2.6) a limit 20–30 mailů za hodinu.

### Fáze 10 – kategorie a horory, vlna 1 (V1.2)
**Kategorie** – sekce / filtr na přehledu; kolekce může být ve více kategoriích (Alien = Sci-fi i Horror), přiřazení v admin panelu:
Superhero · Sci-fi & Fantasy · Animation · Action & Adventure · Horror (+ další podle potřeby).

**Dva typy kolekcí:**
- **série** (MCU, Saw…) – uzavřený seznam filmů,
- **žánrové výběry** (Slasher, Haunted House…) – kurátorský výběr zhruba 15–20 klíčových filmů žánru, aby šel dokončit; film může být v sérii i ve výběru (Scream je v „Scream“ i ve „Slasher“).

**Hororové série:** The Conjuring Universe, Saw, Scream, Halloween, Final Destination, Insidious, A Nightmare on Elm Street, Friday the 13th.

**Hororové žánry – podle návrhu kamaráda, ve třech vlnách po sedmi:**

| Vlna | Verze | Žánry |
|---|---|---|
| 1 | V1.2 | Slasher · Supernatural & Paranormal · Haunted House · Demonic & Exorcism · Psychological · Found Footage · Zombie |
| 2 | V1.5 | Body Horror · Creature Feature · Vampire · Werewolf · Sci-fi Horror · Folk Horror · Horror Comedy |
| 3 | V1.7 | Gore & Splatter · Extreme & Torture · Cosmic Horror · Gothic Horror · Giallo · Eco-horror · Elevated Horror + bonus **J-Horror** |

- **J-Horror** (japonský horor, nápad kamaráda) přibyl jako bonus ve vlně 3 – hororů je tak 8 sérií a 22 žánrových výběrů.
- Výběry filmů sestavuje a spravuje jen správce (Adam); návrhy od ostatních vítány, admin práva ne.

### Fáze 11 – achievementy (V1.3)
Odznaky se počítají ze zhlédnutí, která už jsou v databázi – odemknou se i zpětně.

| Achievement | Úrovně |
|---|---|
| První krok | první zhlédnutý film |
| Sběratel | 10 / 50 / 100 / 200 filmů |
| Čas u filmů | 24 / 100 / 200 hodin |
| Maraton | 3 / 5 / 8 filmů za jeden den |
| Rewatcher | jeden film viděný 3× |
| Completionist | dokončená kolekce – zvlášť pro každou (název podle kolekce, např. „Avenger“ za MCU) |
| Pathfinder (V1.8) | 1 / 3 / 5 dokončených cest |
| Fanoušek kategorie | dokončené kolekce v kategorii (např. „Horror fan“) |

- Úrovně jdou **škálovat** – další stupně se jen připíšou do seznamu.
- Na profilu: odemčené barevně, zamčené šedě s postupem. Při odemčení oznámení.
- „Patha“ od kamaráda → vyřešeno: **obojí** – úrovně a XP (V1.4) i cesty (V1.8).

## Historie fází

### Fáze 0 – infrastruktura ✅ (4. 11. 2026)
- Repozitář `my-movie-diary` (veřejný, MIT), Git nastavený na `Adam Kopecký` a no-reply e-mail GitHubu (soukromý e-mail se nezobrazí v historii).
- GitHub Pages přes GitHub Actions (`deploy-pages.yml`) – nasazuje se jen složka `web/`, workflow běží jen při změně webu.
- Supabase projekt `my-movie-diary` (Free, West EU – Irsko).
- TMDB účet s Developer klíčem (osobní nekomerční použití), Read Access Token uložený v Supabase Secrets jako `TMDB_READ_TOKEN`.

#### Rozhodnutí ve fázi 0
- **Web ve složce `web/`, dokumentace v `docs/`** – GitHub Pages umí nasazovat i ze složky `docs/`, proto je web oddělený a nasazuje se přes Actions; dokumentace se tak na web nedostane.
- **Propojení Supabase s GitHubem** (automatické nasazování migrací) se při zakládání neuložilo. *Změněno ve fázi 1a – nezapíná se, migrace se spouštějí ručně.*

### Fáze 1a – struktura databáze ✅ (4. 11. 2026)
- Migrace `20261104230000_initial_schema.sql`: tabulky `profiles`, `films`, `universes`, `universe_items`, `watches`, `watchlist`, `heartbeat`, pravidla RLS, oprávnění pro Data API.
- Automatický profil při registraci (trigger na `auth.users`): nickname z registračního formuláře, u přihlášení bez nicku (Google) `user_xxxxxxxx`.
- Pohledy `universe_progress` (postup v univerzech) a `my_film_counts` (počet a poslední zhlédnutí filmu); funkce `remove_latest_watch` (−1) a `ping` (keep-alive).
- GitHub Action `keep-alive.yml` volá `ping()` každé 3 dny (ručně: Actions → Keep Supabase awake → Run workflow).
- Migrace otestovaná předem na lokálním PostgreSQL 16 s napodobeným prostředím Supabase (role, `auth.uid()`).

#### Rozhodnutí ve fázi 1a
- **Migrace se spouštějí ručně v SQL Editoru**, v repozitáři jsou kvůli historii a zprovoznění od nuly. Automatické nasazování z GitHubu se nezapíná – migrace spuštěná ručně by se zkusila spustit znovu a skončila by chybou.
- **Názvy migrací ve formátu Supabase CLI** (`RRRRMMDDHHMMSS_popis.sql`) – kdyby se později přešlo na CLI, soubory se nemusí přejmenovávat.
- **Nepřihlášený uživatel smí číst `watches`** (oprávnění GRANT), ale RLS mu neukáže žádný řádek – pohled `universe_progress` tak funguje i bez přihlášení (0 zhlédnutí).
- **Funkce běží s `set search_path = ''`** a plně kvalifikovanými názvy (`public.watches`) – ochrana proti podvržení tabulek, doporučení Supabase.

### Fáze 1b – data o filmech ✅ (5. 11. 2026)
- Edge Function `tmdb` (akce `import`): pro každý film ze seedu najde film v TMDB podle názvu a roku, stáhne detail (název, původní název, datum, délka, plakát, popis), uloží ho do `films` a sestaví univerza a jejich položky.
- Seed `supabase/seed/universes.json`: 16 univerz, 202 filmů. Import uložil 201 (Avengers: Doomsday ještě nevyšel), import trvá ~20 s.
- Migrace `20261105000000_service_role_grants.sql`: oprávnění pro `service_role`.
- Report importu ukáže varování (jiný název / rok v TMDB), nevydané a nenalezené filmy – všech 5 varování při prvním importu byly správné shody.

#### Rozhodnutí ve fázi 1b
- **Seed podle názvu a roku, ne podle TMDB ID** – ID se nemusí dohledávat ručně. Když hledání nestačí, doplní se do seedu `"tmdb": <id>`.
- **Seed je zdroj pravdy:** import je opakovatelný (upsert) a z univerza smaže položky, které v seedu nejsou. Úprava univerza = úprava JSON a nový import (lze i jen jedno univerzum přes `&only=<slug>`).
- **Nevydané filmy se přeskočí** (TMDB status jiný než „Released“) – po premiéře stačí import pustit znovu.
- **Import chrání správcovský klíč** `MMD_ADMIN_KEY` (Supabase Secrets, hlavička `x-admin-key`); ověřování JWT je u funkce vypnuté, protože publishable key není JWT.
- **`service_role` potřebuje oprávnění GRANT** – RLS obchází, ale při vypnutém automatickém zpřístupnění tabulek nemá k tabulkám přístup. Výchozí oprávnění (`alter default privileges`) platí i pro budoucí tabulky.
- **Hlavní obal univerza** = plakát prvního povinného filmu.
- **Spider-Man obsahuje i filmy z MCU** (Tom Holland) – film může být ve více univerzech. Sony's Spider-Man Universe (Venom…) je volitelné, stejně jako AvP u Alienu, Hobbs & Shaw, Zack Snyder's Justice League, Nausicaä a The Red Turtle.

### Fáze 2 – kostra webu a přihlášení ✅ (5. 11. 2026)
- Web v `web/`: jedna stránka `index.html`, ES moduly bez build kroku, `supabase-js` z CDN jsDelivr.
- Hash router (`#/`, `#/universe/<slug>`, `#/login`, `#/register`, `#/profile`), stránka 404.
- Registrace (nickname, e-mail, heslo), přihlášení, odhlášení; nickname v hlavičce.
- Migrace `20261105010000_username_check.sql`: unikátní nickname bez ohledu na velikost písmen a funkce `is_username_available` (registrace se ptá dřív, než účet založí).
- Před nasazením otestováno v Chromiu (Playwright) proti napodobenému Supabase – registrace, přihlášení, counter, odhlášení, 404.

#### Rozhodnutí ve fázi 2
- **Čistý JavaScript bez frameworku**, prvky se skládají funkcí `h()` přes `textContent` – nikdy `innerHTML`, názvy filmů ani nicky nemůžou do stránky podstrčit kód.
- **Logika (`auth.js`, `data.js`) oddělená od obrazovek (`views/`)**, texty rozhraní v `texts.js`.
- **Potvrzování e-mailu je vypnuté** (Supabase → Authentication → Email → Confirm email). Bezplatná e-mailová služba Supabase posílá jen členům projektu a jen pár e-mailů za hodinu – kamarádi by se nezaregistrovali. Kdyby bylo potřeba, napojí se vlastní SMTP (např. Resend).
- **Site URL a Redirect URLs** v Supabase = adresa webu – jinak odkazy z e-mailů a návrat z Google vedou na `localhost:3000`.

### Fáze 2b – přihlášení přes Google ✅ (5. 11. 2026)
- Tlačítko „Continue with Google“ na přihlášení i registraci.
- Google Cloud projekt „My Movie Diary“: OAuth klient (Web application), origin `https://kopejdos.github.io`, redirect `https://<projekt>.supabase.co/auth/v1/callback`; aplikace zveřejněná (In production) – přihlásit se může kdokoli.
- Stránka `web/privacy.html` (zásady ochrany osobních údajů) – Google ji vyžaduje pro zveřejnění; odkaz v patičce.

#### Rozhodnutí ve fázi 2b
- **PKCE** (`flowType: "pkce"`): výsledek přihlášení se vrací jako `?code=…`, ne v `#…` – hash patří routeru.
- **Google uživatel dostane nickname `user_xxxxxxxx`** a web ho po prvním přihlášení pošle na profil zvolit si vlastní.
- **Bez loga aplikace v Google Cloud** – logo by vyžadovalo ruční ověření aplikace Googlem (několik dní).
- **Kontakt pro smazání účtu v Privacy Policy = GitHub Issues**, ne osobní e-mail (stránka je veřejná).

### Fáze 2c – účty ✅ (5. 11. 2026)
- Přihlášení **nickem nebo e-mailem** v jednom poli (s `@` = e-mail).
- Edge Function `login` + migrace `20261105030000_login_by_username.sql`: funkce `email_for_username`, kterou smí volat jen `service_role`.
- Profil (`#/profile`): změna nicku; štítek Administrator.
- Migrace `20261105020000_profiles_admin.sql`: sloupec `profiles.is_admin`; uživatel smí ve svém profilu měnit jen `username`.
- Admin účet (`admin`, e-mail `adiskop987+admin@gmail.com`) založený ručně v Authentication → Users, `is_admin` nastavený v SQL.
- Nové univerzum **The Maze Runner** (Labyrint), import jen jednoho univerza přes `&only=maze-runner`.

#### Rozhodnutí ve fázi 2c
- **Přihlášení nickem přes Edge Function**, ne přes veřejnou databázovou funkci – jinak by šlo z nicku zjistit cizí e-mail. Funkce vrací stejnou chybu pro neexistující nick i špatné heslo.
- **Oprávnění na sloupec** (`grant update (username)`) – pravidlo RLS omezí řádek na vlastní profil, oprávnění omezí sloupce; `is_admin` si nikdo nenastaví sám.
- **Heslo admin účtu není v repozitáři ani v migracích**, účet se zakládá ručně.

### Fáze 3 – univerza a zhlédnutí ✅ (5. 11. 2026)
- Přehled univerz: kartičky s plakátem prvního filmu a ukazatelem postupu (nepřihlášený vidí počet filmů).
- Detail univerza: filmy v pořadí vydání, nadpisy skupin, rok, délka, stav („Watched 2× · Last: 5 Nov 2026“), counter − / +, ukazatel postupu; volitelné filmy čárkovaně a mimo postup.

#### Rozhodnutí ve fázi 3
- **Optimistický counter:** číslo i postup se změní hned po kliknutí, dotaz běží na pozadí; při chybě se změna vrátí a ukáže se hláška.
- **Datum zhlédnutí posílá web podle hodin uživatele** – databáze běží v UTC a po půlnoci by zapsala včerejšek.
- **Po −1 se počty načtou znovu** – může se změnit datum posledního zhlédnutí.

### Fáze 4 – redesign ✅ (5. 11. 2026)
- **Kombinace dvou vzorů:** základ z vlastní RimWorld prezentace (teplé tmavé barvy, mosazný akcent, nadpisy **Chakra Petch**, fotka přecházející do pozadí) + prvky z rozvrhu spolužáka (tečkovaná mřížka, barevné záře v rozích, lesklé karty, pilulková tlačítka, šrafování). Kód rozvrhu se nepřebíral, jen styl.
- **Barva každého univerza** (`universes.color`, v seedu `"color"`): záře pozadí, proužek a záře karty, tlačítka, ukazatel postupu, nadpisy skupin.
- **Banner v detailu univerza:** širokoúhlý záběr z filmu (TMDB backdrop, `films.backdrop_path`) přes celou šířku, ztmavený a v dolní části zprůhledněný do tečkovaného pozadí.
- **Up next** v detailu (další neviděný povinný film, tlačítko „+ Mark as watched“; po dokončení 🏆) a **Continue watching** na přehledu (další film z univerza, které uživatel sledoval naposledy).
- **Světlý a tmavý režim** s přepínačem ☀ / ☾ v hlavičce; bez volby podle systému, volba se pamatuje v prohlížeči.
- Migrace `20261105040000_universe_color_backdrop.sql`, nová verze funkce `tmdb` (ukládá backdrop a barvu) a nový import všech univerz.

#### Rozhodnutí ve fázi 4
- **Vlastní písmo z prezentace, ne písmo spolužáka** – web má vlastní rukopis; text zůstává v Inter (čitelnost).
- **Barva univerza jako proměnná CSS `--u`** na celé stránce (nastavuje `theme.js`), barva textu na ní (`--u-ink`) se dopočítá podle jasu – na žluté je černý text, na modré bílý.
- **Backdrop místo plakátu pro banner** – plakát je na výšku a v širokém banneru by se ořízl.
- **Banner jako samostatná vrstva s maskou** (`mask-image`) – dole zprůhlední, takže mezi bannerem a tečkovaným pozadím není předěl.
- **Režim se nastaví malým skriptem v `<head>` ještě před vykreslením** – jinak by stránka při načtení problikla tmavým režimem.
- **Tematické barvy univerz** (MCU červená, Ghibli mátová…) místo náhodné palety; admin je později může změnit.

### Fáze 5 – admin panel ✅ (5. 11. 2026)
- Odkaz **Admin** v hlavičce (jen pro správce), záložky **Universes** a **Users**.
- **Univerza:** seznam s barvou, adresou a počtem filmů; posun nahoru / dolů (pořadí na přehledu); nové univerzum (název, adresa se doplní z názvu, popis, barva); smazání s potvrzením.
- **Editor univerza** (`#/admin/universe/<slug>`): název, popis, barva (náhled hned při výběru); filmy – skupina, číslo v příběhu, volitelný, „Use as cover“, posun, odebrání; **přidání filmu hledáním v TMDB** přímo z webu.
- **Uživatelé:** nick, e-mail, způsob přihlášení (Email / Google), počet zhlédnutí, datum registrace; udělit / odebrat správce; smazat účet (i se všemi zhlédnutími). Sám sebe správce měnit ani smazat nemůže.
- Migrace `20261105050000_admin_panel.sql`: funkce `is_admin()` a pravidla RLS – univerza a jejich položky smí zakládat, měnit a mazat jen správce.
- Edge Function `admin`: `search`, `add-film`, `users`, `set-admin`, `delete-user`.

#### Rozhodnutí ve fázi 5
- **Univerza a položky upravuje web přímo přes Supabase** – pravidla RLS s `is_admin()` pustí jen správce, není potřeba serverový kód.
- **TMDB a uživatelé přes Edge Function `admin`** – TMDB token a serverový klíč (seznam účtů, mazání) nesmí do prohlížeče. Funkce si sama ověří přístupový token a příznak správce.
- **Úpravy filmu se ukládají hned po opuštění pole** (událost `change`) – bez tlačítka Uložit u každého řádku.
- **Potvrzení mazání přes `window.confirm`** – jednoduché a funguje na telefonu.
- **Seed vs. admin panel:** import ze seedu je dál zdroj pravdy pro univerza v `universes.json` – **přepíše změny z admin panelu a smaže filmy, které v seedu nejsou**. Univerza založená v admin panelu (nejsou v seedu) import nechá být. Po zavedení admin panelu se plný import nespouští; nová univerza a filmy se přidávají přes panel.

### Fáze 6 – řazení a filtr ✅ (5. 11. 2026)
- V detailu univerza přepínač **Release order / Story order** (jen u univerz, kde má aspoň jeden film číslo v příběhu) a přepínač **Unwatched only**.
- V pořadí příběhu se neukazují nadpisy skupin (rozházely by se); **Up next** se řídí zvoleným pořadím.
- Pořadí příběhu v seedu (`"story"`) pro MCU, Star Wars, X-Men a Alien; ostatní univerza mají příběh shodný s vydáním. Dá se upravit i v admin panelu (Story #).

#### Rozhodnutí ve fázi 6
- **Film bez čísla v příběhu jde v pořadí příběhu na konec** (podle vydání) – univerzum nemusí být očíslované celé.
- **Volby se pamatují v prohlížeči** (`prefs.js`, localStorage) společně pro všechna univerza.
- **Pořadí příběhu je přibližné** – chronologie MCU a X-Men se mezi zdroji liší; slouží jako vodítko, ne jako oficiální timeline.

### Fáze 7 – watchlist ✅ (5. 11. 2026)
- **Hvězdička ☆ / ★** u každého filmu v detailu univerza – přidá film do watchlistu nebo ho odebere.
- Stránka **Watchlist** (`#/watchlist`, odkaz ★ v hlavičce): filmy od naposledy přidaného, s rokem, délkou, datem přidání a barevnými odkazy na univerza, ve kterých film je; tlačítka „+ Mark as watched“ a „Remove from watchlist“.
- Migrace `20261105060000_watchlist.sql`: trigger – **film označený jako viděný sám zmizí z watchlistu**, ať se zhlédnutí zapíše odkudkoli (detail, Up next, Continue watching, watchlist).
- Na úzkém telefonu se v hlavičce schová odkaz „Universes“ (na přehled vede logo) a „Sign out“ (odhlášení je na stránce profilu); u odkazu Watchlist zůstane jen ★.
- Správné jednotné číslo („1 movie“).

#### Rozhodnutí ve fázi 7
- **Odebrání z watchlistu po zhlédnutí řeší databáze (trigger)**, ne web – platí pro všechna místa, kde jde film označit jako viděný, i pro budoucí.
- **Watchlist napříč univerzy**, ne zvlášť pro každé univerzum – jeden seznam „na víkend“; univerzum filmu je vidět u každé položky.
- **Hvězdička jde i u viděného filmu** – „chci znovu vidět“; po dalším zhlédnutí z watchlistu opět zmizí.

### Fáze 8 – PWA ✅ (5. 11. 2026) – **V1.0**
- **Instalace na plochu:** `manifest.webmanifest` (název, krátký název „MMD“, barvy, režim `standalone`), ikony 192 / 512 px, maskovatelná ikona pro Android a ikona pro iPhone.
- **Ikona:** filmová klapka v mosazné barvě s nápisem „MMD“ v písmu Chakra Petch, tmavé pozadí s tečkovanou mřížkou (vygenerovaná skriptem, stejný styl jako web).
- **Tlačítko „⤓ Install“** v hlavičce (Chrome, Edge, Android – jen když jde aplikace nainstalovat) a karta **Install the app** na profilu: tlačítko, návod pro iPhone (Sdílet → Přidat na plochu), nebo potvrzení, že aplikace běží nainstalovaná.
- **Service worker** (`sw.js`): soubory webu vždy ověří u serveru (síť první, bez mezipaměti prohlížeče) – **nová verze je po nasazení vidět hned, bez Ctrl+F5**; bez internetu se aplikace otevře z uložené verze. Knihovna Supabase a písma z mezipaměti.
- Hlášky „You are offline“ / „Back online“.
- Otestováno v Chromiu: registrace, uložení 29 souborů, otevření a navigace bez internetu.

#### Rozhodnutí ve fázi 8
- **Síť první pro soubory webu** místo „mezipaměť první“ – u často nasazovaného webu je důležitější aktuálnost; offline je jen záloha. Řeší i problém, kdy prohlížeč držel starý JavaScript.
- **Data ze Supabase se offline neukládají** – zhlédnutí bez připojení by se musela synchronizovat (složité, zatím zbytečné); offline aplikace jen upozorní.
- **Obrázky z TMDB service worker neukládá** – načítají se bez CORS a Chrome by si je v mezipaměti počítal po megabajtech; obstará je běžná mezipaměť prohlížeče.
- **Vlastní tlačítko Install** místo automatické lišty prohlížeče – nabídne se až na vhodném místě (hlavička, profil), ne hned po otevření.
- **Verze mezipaměti v `sw.js` (`VERSION`)** – při velké změně struktury se zvýší a staré mezipaměti se smažou.

### Fáze 9 – nová univerza ✅ (5. 11. 2026) – **V1.1**
- Univerza **Mad Max**, **Avatar**, **Disney Animation**, **Pixar**, **DreamWorks Animation** v seedu, import po jednom (`&only=<slug>`).
- Disney ve skupinách podle období (Golden Age, Wartime Era, Silver Age, Bronze Age, Disney Renaissance, Post-Renaissance, Revival) + skupina **Live-action remakes** (volitelné); Pixar a DreamWorks ve skupinách podle desetiletí.
- Verze a měsíc aktualizace v patičce (`APP_VERSION`, `APP_UPDATED` v `config.js`), `CHANGELOG.md`.

#### Rozhodnutí ve fázi 9
- **Disney = Walt Disney Animation Studios** (oficiální řada animovaných filmů), ne vše od Disneyho – Pixar má vlastní univerzum.
- **Hrané remaky a hrané / hybridní filmy DreamWorks jsou volitelné** – patří k tématu, ale nepočítají se do postupu.
- **Koprodukce DreamWorks s Aardmanem** (Chicken Run, Wallace & Gromit, Flushed Away) jsou v řadě, protože je DreamWorks Animation oficiálně vede ve své filmografii.
- **Nevydané filmy** (Hexed – listopad 2026, Avatar 4 a 5) import přeskočí; po premiéře stačí import daného univerza pustit znovu.
- **Žádné krátkometrážní filmy.**

### V1.1.1 – přejmenování na Collections ✅ (5. 11. 2026)
- „Universes“ → **„Collections“** ve všech textech (přehled, detail, watchlist, admin panel, popis webu a aplikace).
- Adresy `#/collection/<slug>` a `#/admin/collection/<slug>`; staré `#/universe/…` se přesměrují (bez záznamu v historii, Zpět necyklí).

#### Rozhodnutí ve V1.1.1
- **„Collection“ sedí na všechno** – série (MCU), studia (Pixar) i žánrové výběry (Slasher); „universe“ sedělo jen na série.
- **Interní název zůstává „universe“** – tabulky `universes`, `universe_items`, pohled `universe_progress`, názvy souborů a funkcí v kódu. Přejmenování databáze by znamenalo migraci a úpravy všech funkcí bez viditelného přínosu. V dokumentaci a kódu tedy „universe“ = kolekce.

### Fáze 10 – kategorie a horory, vlna 1 ✅ (5. 11. 2026) – **V1.2**
- **Kategorie** (tabulky `categories`, `universe_categories`): Superhero, Sci-fi & Fantasy, Animation, Action & Adventure, Horror. Na přehledu **filtr** (pilulky, posouvatelné do strany na telefonu, volba se pamatuje) s počtem kolekcí.
- **Typ kolekce** (`universes.kind`): série / studio / žánrový výběr. Přehled se seskupí do sekcí **Series / Studios / Genre picks** (nadpisy jen když je typů víc).
- V detailu kolekce pilulky s kategoriemi a štítek „Genre pick“.
- Admin panel: v editoru kolekce **typ** a **kategorie** (zaškrtávací pole); v seznamu štítek Studio / Genre pick.
- **8 hororových sérií** (Conjuring – s pořadím příběhu, Saw – Saw X mezi Saw a Saw II, Scream, Halloween – skupiny podle časových linií, Final Destination – pětka jako prequel, Insidious, A Nightmare on Elm Street, Friday the 13th; remaky a crossover Freddy vs. Jason volitelné).
- **7 žánrových výběrů, vlna 1** (13–17 filmů): Slasher, Supernatural & Paranormal, Haunted House, Demonic & Exorcism, Psychological Horror, Found Footage, Zombie.
- Migrace `20261105070000_categories.sql` (vytvoří kategorie a přiřadí stávající kolekce), nová verze funkce `tmdb` (typ a kategorie ze seedu).

#### Rozhodnutí ve fázi 10
- **Kategorie jako vazba M:N** – kolekce může být ve více kategoriích (Alien = Sci-fi i Horror, Jurassic Park = Sci-fi i Action).
- **Stávající kolekce přiřazuje migrace**, ne import – plný import by přepsal úpravy z admin panelu. Import (s `&only=`) nastaví typ a kategorie jen u importované kolekce.
- **Žánrové výběry jsou kurátorské** (zhruba 15 klíčových filmů) – žánr má stovky filmů a kolekce musí jít dokončit. Film může být v sérii i ve výběru (Scream, The Conjuring…).
- **Žánrové výběry řazené podle roku vydání**, bez skupin a bez pořadí příběhu.
- **Bez Saw XI** (stažen z plánu Lionsgate) a **Insidious 6** (zatím bez názvu a data) – přidají se po premiéře.

### V1.2.1 – úklid ✅ (5. 11. 2026)
- Skript **`scripts/import.sh`** místo dlouhého `curl`: `./scripts/import.sh saw scream`, klíč se zadá skrytě, krátké shrnutí ke každé kolekci; `--all` jen s potvrzením (přepíše úpravy z admin panelu).
- Reporty importu ve složce **`import-reports/`** (Git ji ignoruje) – hlavní složka zůstává čistá.
- Pravidlo **pořadí kroků při vydání** (migrace → funkce → import → push).
- Opraveno „1 collections“ → „1 collection“.

### Fáze 11 – achievementy ✅ (5. 11. 2026) – **V1.3**
- Na profilu sekce **Achievements**: First Steps, Collector (10 / 50 / 100 / 200 filmů), Screen Time (24 / 100 / 200 h), Marathon (3 / 5 / 8 za den), Rewatcher (3×), Completionist (1 / 5 / 10 / 20 kolekcí) a **Fan** za každou kategorii (1 / 3 / 5 dokončených kolekcí).
- Úrovně Bronze → Silver → Gold → Platinum (→ Diamond → Legend pro budoucí rozšíření), u každé datum odemčení; zamčené šedě s postupem k další úrovni.
- Sekce **Completed collections** – odznaky dokončených kolekcí v jejich barvě, s datem dokončení.
- **Oznámení** „🏆 Achievement unlocked: …“ a „🏆 Collection complete: …“ po zhlédnutí, odkudkoli (detail, Up next, Continue watching, watchlist).
- Bez migrace – vše se počítá ze zhlédnutí, která už v databázi jsou.

#### Rozhodnutí ve fázi 11
- **Achievementy se počítají, neukládají** – odemknou se i zpětně, nemůžou se rozejít s daty a nepotřebují tabulku ani trigger. Datum odemčení se dopočítá z data zhlédnutí.
- **Hodiny = délka filmu × počet zhlédnutí** (i opakovaná zhlédnutí); „filmy“ u Collectora = různé filmy.
- **Úrovně se škálují v jednom místě** (`ACHIEVEMENTS` v `achievements.js`) – další stupeň = další číslo v seznamu.
- **Fanoušek kategorie** má úrovně jen do počtu kolekcí v kategorii; menší kategorie má jako nejvyšší úroveň „dokonči všechny“.
- **Oznámení se hlídají v prohlížeči** (localStorage, klíč podle uživatele). Při prvním přihlášení v prohlížeči se jen uloží výchozí stav, aby nepřišla lavina oznámení za všechno dřívější; každé další odemčení se oznámí. Kontrola běží s malým zpožděním po změně zhlédnutí (víc kliknutí = jedna kontrola).
- **Zhlédnutí se načítají po částech po 1000** (limit Supabase), aby výpočet fungoval i pro velké deníky.
- **„Patha“ od kamaráda** – rozhodnuto později: obojí, úrovně / XP (V1.4) a cesty (V1.8).

### Fáze 12 – úrovně a XP ✅ (5. 11. 2026) – **V1.4**
- **XP:** +10 za nový film, +3 za opakované zhlédnutí, +100 za dokončenou kolekci, za úroveň achievementu +25 (Bronze) / +50 (Silver) / +100 (Gold) / +200 (Platinum a výš).
- **Úroveň:** potřeba XP roste (2 → 100, 3 → 300, 4 → 600, 5 → 1000, 10 → 4500, 25 → 30 000); bez stropu.
- **Filmové tituly:** Extra (1) → Stand-in (3) → Stunt Double (5) → Supporting Actor (7) → Lead Actor (10) → Director (13) → Producer (16) → Studio Head (20) → Legend (25+).
- Na profilu **karta úrovně** (číslo, titul, XP do další úrovně, rozpad podle zdroje); v hlavičce **odznak úrovně** u nicku; oznámení **„⬆️ Level up!“**.
- Na obrazovce nejvýš 4 oznámení najednou.
- Do kolekce Insidious doplněn **Insidious: Out of the Further** (2026) – tip od kamaráda.

#### Rozhodnutí ve fázi 12
- **XP se počítají, neukládají** – stejně jako achievementy (zpětně, bez tabulky); pravidla a tituly na jednom místě (`XP_RULES`, `LEVEL_TITLES` v `achievements.js`).
- **Úroveň roste kvadraticky** – první úrovně rychle, vyšší pomaleji; běžný deník (stovky filmů, desítky kolekcí) se pohybuje kolem úrovně 10 (Lead Actor), Legend je pro opravdové nadšence.
- **Opakované zhlédnutí dává méně XP** než nový film – motivace objevovat nové filmy.
- **Výpočet úrovně a achievementů jedním dotazem** po přihlášení a po každé změně zhlédnutí; hlavička jen zobrazí uložený výsledek.

### V1.4.1 – rychlost načítání ✅ (5. 11. 2026)
- **Knihovna Supabase v projektu** (`web/vendor/supabase-js-2.119.0.min.js`, jeden minifikovaný soubor ~225 kB, po kompresi ~60 kB) místo řetězu desítek souborů z CDN.
- **Písma v projektu** (`web/fonts/`) místo Google Fonts – bez blokování prvního vykreslení a bez spojení na dva další servery; latinka se přednačítá.
- **`modulepreload`** všech modulů v `index.html` – prohlížeč je stáhne najednou, ne postupně podle importů.
- **Nový service worker** (`mmd-v2`): soubory webu okamžitě z mezipaměti a ověření na pozadí; při nové verzi na serveru oznámení **„A new version is available · Reload“**; stránky síť první s limitem 3 s; soubory s verzí v názvu (vendor, písma) jen z mezipaměti.
- **Přehled:** kolekce a kategorie se načítají souběžně, mřížka se vykreslí hned a „Continue watching“ se doplní do hero karty, až bude hotové; plakáty první řady přednostně.
- **Achievementy a level** se po startu počítají až po prvním vykreslení (nezdržují dotazy na data).
- Měření (Chromium, 100 ms latence): opakované otevření ~180 ms, 27 z 28 souborů z mezipaměti.

#### Rozhodnutí ve V1.4.1
- **Knihovna jako soubor v repozitáři, ne z CDN** – jeden požadavek, žádná závislost na cizím serveru, funguje offline; aktualizace ručně (postup v `setup.md`). Verze v názvu souboru = service worker ho nemusí ověřovat.
- **„Stale-while-revalidate“ + tlačítko Reload** místo „síť první“ pro soubory webu – rychlost při každém otevření; nová verze se nabídne hned po nasazení (porovnání ETag / Last-Modified z GitHub Pages).
- **Písma s `unicode-range`** – latin-ext (čeština v nickách) se stáhne, jen když je potřeba.

### Fáze 13 – horory, vlna 2 ✅ (5. 11. 2026) – **V1.5**
- 7 žánrových výběrů (14–15 filmů): **Body Horror**, **Creature Feature**, **Vampire**, **Werewolf**, **Sci-fi Horror** (i v kategorii Sci-fi & Fantasy), **Folk Horror**, **Horror Comedy**.
- Včetně novinek 2024–2025: The Substance, Together, Nosferatu (2024), Sinners, Wolf Man, Alien: Romulus, Companion, Beetlejuice Beetlejuice.
- Jen obsah (seed) – web, databáze ani funkce se nemění.

#### Rozhodnutí ve fázi 13
- **Překryvy jsou v pořádku** – Alien je ve své sérii i v Sci-fi Horror, Shaun of the Dead v Zombie i Horror Comedy, Jaws v Creature Feature (a později možná i Eco-horror); zhlédnutí se počítá všude.
- **Remaky se stejným názvem odliší rok** (Nosferatu 1922 / 2024, Dracula 1931 / 1958).
- **Krátké a obecné názvy připnout TMDB id rovnou v seedu** – import u Society našel *Dead Poets Society*
  a u Raw dokument *Raw Footage*. Opraveno ve **V1.5.1** (`"tmdb": 22244` a `393519`). Ostatní varování
  (The Cabin in the Woods 2012, Splice 2010, Blood on Satan's Claw bez „The“) byla správná.

### Fáze 14 – vyhledávání ✅ (5. 11. 2026) – **V1.6**
- Nová stránka **`#/search?q=…`** – vstup přes lupu v hlavičce, lištu „Search movies and collections…“ na přehledu
  a klávesu **/** odkudkoli (mimo textová pole).
- Hledá **filmy** (název i původní název) a **kolekce** (název, zkratka v adrese, slabší shoda podle popisu).
- U filmu: rok, délka, **všechny kolekce, ve kterých je** (odkazy), počet zhlédnutí, ☆ watchlist a +1 / −1.
- Filtr **All / Unwatched / Watched** (pamatuje se), nejvýš 60 filmů a 6 kolekcí – víc chce upřesnit dotaz.
- Klikací příklady v prázdném hledání, Esc smaže pole, Enter na telefonu schová klávesnici.
- Nové soubory: `web/js/search.js` (logika), `web/js/views/search.js` (obrazovka); router umí `?parametry`.

#### Rozhodnutí ve fázi 14
- **Hledá se v prohlížeči, ne v databázi** – ~650 filmů je pár desítek kB; jedno načtení (drží se 5 minut
  v paměti) a pak výsledky při každém úhozu bez čekání na síť. Databáze ani funkce se nemění. Při tisících
  filmů by se přešlo na fulltext v Postgresu.
- **Načítání po stránkách po 1000 řádcích** (`fetchAllRows`) – Supabase vrací nejvýš 1000 řádků na dotaz
  a s vlnou 3 hororů by se k limitu blížilo.
- **Normalizace textu** – malá písmena, bez diakritiky (NFKD, takže i „Alien³“ → „alien3“), bez interpunkce
  a apostrofů; navíc „slepená“ podoba bez mezer, takže „spiderman“ najde „Spider-Man“.
- **Pořadí výsledků** – přesná shoda → slepená shoda → název tak začíná → všechna slova sedí na začátky slov
  → shoda uvnitř slova; při shodě starší film dřív (série jdou přirozeně za sebou).
- **Rok v dotazu se porovná s rokem filmu** – „alien 1979“ najde jen původní Vetřelec, „2024“ všechny filmy roku.
- **Psaní nepřidává záznamy do historie** (`history.replaceState`) – tlačítko Zpět vede zpět na předchozí stránku,
  ale adresa s `?q=` se dá poslat nebo uložit.
- **Hledá se jen v kolekcích aplikace**, ne v celé TMDB – přidávání filmů zůstává na adminovi.

### Fáze 15 – horory, vlna 3 ✅ (5. 11. 2026) – **V1.7**
- 8 žánrových výběrů (14–15 filmů): **Gore & Splatter**, **Extreme & Torture**, **Cosmic Horror**, **Gothic Horror**,
  **Giallo**, **Eco-horror**, **Elevated Horror** a bonus **J-Horror**. Hororová kategorie je tím kompletní.
- Novinky: Terrifier 3, Frankenstein (2025, del Toro), Longlegs, Weapons.
- Jen obsah (seed) – web, databáze ani funkce se nemění.

#### Rozhodnutí ve fázi 15
- **TMDB id připnuté předem** u krátkých názvů (X, Us, Pearl, House, Opera) podle pravidla z V1.5.1 – i v kolekcích
  Slasher a Psychological Horror, kde už X, Us a Pearl byly, aby šlo o tentýž film.
- **V1.7.1:** import i tak minul **Audition** (našel *Auditions from Beyond*) a **Hostel** (našel *Dr. Rage*) – TMDB je
  vede s rokem premiéry 2000 a 2006, hledání s rokem 1999 / 2005 je nenašlo. Připnuto (`11075`, `1690`).
  Ostatní varování (jiný rok premiéry, Tenebrae = Tenebre) byla správná.
- **Extreme & Torture bez nejkontroverznějších titulů** (např. A Serbian Film) – výběr drží známé a kriticky
  probírané filmy žánru; popis kolekce upozorňuje, že není pro slabé povahy.
- **Giallo má žlutou barvu** – „giallo“ je italsky žlutá (podle žlutých obálek detektivek).

### Fáze 16 – cesty / paths ✅ (5. 11. 2026) – **V1.8**
Nápad kamaráda („dal bych nějakou pathu a achievementy“ → „a co obojí?“).
- **Cesta = nový typ kolekce** (`kind = 'path'`): kurátorská trasa krok za krokem, pořadí = `release_order`,
  u každého kroku krátká poznámka, proč film vidět (`universe_items.note`).
- **6 cest** (jen z filmů, které už v aplikaci jsou):
  - *MCU Essentials* (12) – v rámci jedné kolekce,
  - *Star Wars: First Watch* (10) – pořadí pro první zhlédnutí (Rogue One před sequely),
  - *Superhero Hall of Fame* (14) – napříč Marvel, DC, X-Men, Spider-Man,
  - *Fantasy Starter* (11) – Harry Potter → Ghibli → Pán prstenů → Avatar,
  - *Animation Essentials* (15) – od Sněhurky (1937) po The Boy and the Heron,
  - *Horror 101* (16) – od Nosferatu po Hereditary.
- **Přehled:** sekce **Paths** jako první, karta se štítkem „🧭 Path“ a počtem kroků.
- **Detail cesty:** očíslované kroky spojené čarou (viděný krok = ✓), poznámky, karta **Next step** se „Step 4 of 12“
  a poznámkou; bez přepínače pořadí; na konci „Path complete“.
- **Achievement Pathfinder** 🧭 – 1 / 3 / 5 dokončených cest. Dokončená cesta je zároveň dokončená kolekce
  (+100 XP, odznak, započítá se i do Completionist a fanouška kategorie).
- **Admin panel:** typ *Path* a u kroků cesty pole **Step note**.
- Migrace `20261105080000_paths.sql`, nová verze funkce `tmdb` (předává `note` ze seedu).
- Oprava seedu: *Talk to Me* sjednoceno na rok 2023 s připnutým id `1008042` (Supernatural i Elevated),
  *Saint Maud* na 2020.

#### Rozhodnutí ve fázi 16
- **Cesta je kolekce, ne nová tabulka** – postup (`universe_progress`), dokončení, XP, hledání, watchlist i admin
  fungují bez dalšího kódu; nový je jen typ a sloupec `note`.
- **Cesty první na přehledu** – jsou to vstupní body pro nováčky („nevím, kde začít“).
- **Poznámky bez spoilerů**, jedna věta, anglicky jako zbytek obsahu.
- **Pořadí cesty je pevné** – žádné „story order“; o pořadí rozhoduje kurátor (Star Wars: First Watch záměrně
  není chronologicky).
- **Úrovně Pathfinderu se přizpůsobí počtu cest** (stejná funkce `scaledTiers` jako u fanoušků kategorií).

### Fáze 17 – statistiky profilu ✅ (5. 11. 2026) – **V1.9**
- Nová stránka **`#/stats`**; na profilu i ve statistikách přepínač **Achievements | Stats** (hlavička beze změny,
  odkaz @nick je aktivní na obou).
- **Dlaždice:** viděné filmy, zhlédnutí (+ opakování), čas (hodiny, od 24 h i „dní v kuse“), dokončené kolekce
  (+ rozkoukané), nejdelší série dní za sebou (+ aktuální 🔥), watchlist.
- **Activity:** sloupcový graf zhlédnutí po měsících za posledních 12 měsíců + přehled po rocích (zhlédnutí, nové filmy).
- **Most watched:** 5 nejčastěji viděných filmů s plakátem a počtem.
- **By release decade** a **By category** (viděné filmy z kolekcí kategorie / všechny, v barvě kategorie).
- **Almost there:** rozkoukané kolekce s nejmenším počtem zbývajících filmů (odkaz rovnou do kolekce).
- **Fun facts:** první zaznamenaný film, nejdelší / nejkratší, nejstarší / nejnovější, nejrušnější den, oblíbený den v týdnu.
- Nové soubory: `web/js/stats.js` (výpočet), `web/js/views/stats.js` (obrazovka).

#### Rozhodnutí ve fázi 17
- **Počítá se v prohlížeči ze stejných dat jako achievementy** (`fetchAchievementData`, jen dotaz na zhlédnutí
  vrací navíc název, plakát a datum vydání filmu) – žádná migrace, žádná funkce, jeden průchod daty.
- **Samostatná stránka, ne další sekce profilu** – profil by byl moc dlouhý; ve V2.0 se obojí spojí do veřejného profilu
  (logika ve `stats.js` je na tohle připravená – dostane data a vrátí čísla).
- **Grafy čistě v CSS** (bez knihovny) podle pravidel pro vizualizace: jedna barva pro velikost (akcent),
  kategorie v jejich barvách vždy s popiskem, hodnoty v barvě textu, hodnota při najetí myší, nejvyšší měsíc
  popsaný vždy, popis grafu pro čtečky obrazovky.
- **Volitelné filmy se do postupu kolekcí nepočítají** (stejně jako v detailu kolekce).
- **„Nejrušnější den“ se ukáže až od 2 filmů za den** – s jedním filmem nic neříká.

### Fáze 18 – sdílení profilu ✅ (5. 11. 2026) – **V2.0**
Z osobního deníku sociální aplikace.
- **Veřejný profil `#/u/<nick>`** – funguje i pro nepřihlášené: iniciála, nick, úroveň a titul, „Member since“,
  počet filmů a dokončených kolekcí, tlačítko **Share**; pod tím přepínač **Achievements | Stats** se stejnými
  kartami a grafy jako vlastní profil (bez watchlistu).
- **Karta Public profile** na vlastním profilu: přepínač Public, odkaz, **Share** (na telefonu systémová nabídka,
  jinak kopie do schránky) a **View**. Uživatel s automatickým nickem z Googlu musí nejdřív zvolit vlastní.
- **Hledání lidí** – v hledání sekce **People** (jen veřejné profily, od 2 znaků), vede na `#/u/<nick>`.
- Migrace `20261105090000_public_profiles.sql`: sloupec `profiles.is_public` (výchozí soukromý), funkce
  `public_profile` a `search_public_profiles`.
- Zásady ochrany soukromí doplněné o sekci **Public profile (optional)**.
- Nové soubory: `web/js/social.js`, `web/js/views/public-profile.js`; achievementy a statistiky jdou vykreslit
  i pro cizí data (`achievementsContent`, `statsContent`), katalog kolekcí se načítá zvlášť (`fetchCatalogData`).
- Načítání po stránkách má nově stabilní řazení (podle `id`) – při víc než 1000 řádcích se stránky nepřekrývají.

#### Rozhodnutí ve fázi 18
- **Soukromý profil je výchozí** (opt-in) – deník je osobní; zveřejnění je vědomé rozhodnutí s vysvětlením, co bude vidět.
- **Funkce místo otevření tabulek** – RLS u `profiles` a `watches` se neměnila; přesně definovaný výstup funkce
  je bezpečnější než pravidlo „smí číst řádky veřejných uživatelů“ (to by pustilo ven všechny sloupce včetně
  hodnocení a poznámek, až se začnou používat).
- **Soukromý a neexistující profil vypadají stejně** – nedá se zjistit, jestli účet s daným nickem existuje.
- **Jeden JSON s celou historií** místo řádků – žádný limit 1000 řádků API; výpočet achievementů, XP a statistik
  pak běží v prohlížeči stejným kódem jako na vlastním profilu.
- **Odkaz je podle nicku** – je čitelný; po změně nicku starý odkaz přestane fungovat (je to vidět v nastavení).
- **Hledání lidí přes `strpos`, ne `LIKE`** – podtržítko v nicku není zástupný znak; minimum 2 znaky a 10 výsledků
  brání vypsání všech uživatelů.
- Ověřeno na lokálním Postgresu: anonym ani jiný uživatel nevidí tabulky, soukromý profil vrací `null`,
  zapnutí admina selže, cizí profil zveřejnit nejde, hodnocení a poznámky se do JSONu nedostanou.

**Plán fází 0–18 je tím dokončený.** Pokračuje kapitola V2.x – optimalizace a bezpečnost.

### Fáze 19 – optimalizace ✅ (5. 11. 2026) – **V2.1**
Měřeno na telefonu (390 px, 2× hustota) s daty ze seedu, před → po:

| Krok | Dotazy do databáze | Obrázky |
|---|---|---|
| Otevření detailu MCU | 2 → **1** | plakáty v seznamu 748 kB → **126 kB** |
| Zpět na přehled | 3 → **1** | – |
| Detail podruhé | 2 → **0** | – |
| Banner na telefonu | – | 210 kB → **95 kB** |

- **Plakáty ve velikosti podle místa:** `w92` žebříček ve statistikách, `w154` řádky filmů a Up next, `w342` karty a hero
  (`POSTER_SIZES` v `config.js`). **Banner** `w780` na telefonu, `w1280` na velké obrazovce (podle šířky × hustoty displeje).
- **Mezipaměť katalogu** (`web/js/cache.js`, 5 minut): seznam kolekcí, kategorie, detail kolekce, katalog pro
  achievementy a statistiky, filmy pro hledání. Ukládá se slib, takže souběžné dotazy sdílí jeden požadavek.
  Zhlédnutí, watchlist a postup se načítají vždy čerstvé.
- **Po každém +1** se kvůli achievementům a levelu stahují jen zhlédnutí, ne celý katalog (~900 řádků).
- **Detail kolekce jedním dotazem** – filmy vnořené v kolekci (`universe_items.order=release_order.asc`) místo dvou
  dotazů po sobě = o jedno čekání na síť méně.
- **Přednačtení** – najetí myší, fokus nebo dotyk na kartu kolekce začne stahovat její data a banner; po kliknutí je
  detail hotový.

#### Rozhodnutí ve fázi 19
- **Mezipaměť jen v paměti, ne v localStorage** – po zavření aplikace se načte čerstvý katalog; žádné riziko
  zastaralých dat mezi verzemi.
- **Admin mezipaměť maže** při každé operaci a při otevření úprav kolekce – změny z admin panelu jsou vidět hned.
- **Bez build kroku (minifikace)** – GitHub Pages soubory komprimuje (gzip/brotli); přínos by byl malý a projekt by
  ztratil jednoduchost „co je v repozitáři, to běží“. Případně ve V2.7.

#### V2.1.1 – stabilní rozložení a rychlejší start
Lighthouse po V2.1 (telefon, přihlášený): Performance 62 – CLS 0,267, TBT 330 ms, LCP 4,5 s. Vlastní měření stejného
scénáře (telefon, CPU 4×, pomalá síť, data ze seedu, průměr 3 běhů):

| Metrika | V2.1 | V2.1.1 |
|---|---|---|
| CLS (posun obsahu) | 0,283 | **0,000** |
| LCP (první plakát) | 3,66 s | **3,09 s** |
| Blokování hlavního vlákna | 79 ms | **48 ms** |

- **Patička** byla při načítání vidět hned pod spinnerem a obsah ji odsunul (největší část CLS) → `main` má
  `min-height: 100vh`.
- **Hlavička** měla před spuštěním JavaScriptu výšku 0 a pak 61 px → pevná `min-height`.
- **Hero karta** – zástupná i hotová mají stejnou minimální výšku podle šířky obrazovky (`--hero-min`).
- **Data přehledu se stahují hned při startu** (`warmOverview`), souběžně s přihlášením a načtením profilu; postup
  se drží 10 s v mezipaměti, aby ho přednačtení a první vykreslení sdílely, a zahodí se po zhlédnutí a změně přihlášení.
- **Obrazovky na vyžádání** – přehled a detail kolekce se načítají hned, ostatní (admin, hledání, statistiky, profil,
  přihlášení, watchlist, veřejný profil) dynamickým importem až při prvním otevření; `modulepreload` jen pro startovní
  moduly (17 místo 31). Offline dál fungují všechny (service worker je má uložené).
- **Achievementy a level** se po startu počítají až ve volné chvíli prohlížeče (`requestIdleCallback`).
- **Sekce kolekcí mimo obrazovku** se vykreslí, až k nim uživatel doroluje (`content-visibility: auto`).

Nedá se ovlivnit: „Use efficient cache lifetimes“ – GitHub Pages posílá všem souborům `max-age=600`; opakované
návštěvy to řeší service worker (Lighthouse ho nezapočítává). Na V2.7 zůstává: menší knihovna Supabase (jen
přihlášení a databáze, bez realtime a storage), případně minifikace.

### Fáze 20 – o aplikaci a pravidla ✅ (5. 11. 2026) – **V2.2**
- Stránka **About** (`#/about`): co je MMD, kdo ho dělá, pravidla komunity ve zkratce, kontakt, data, poděkování a verze.
- **Patička** na všech stránkách: About · Terms · Privacy · Contact · GitHub, verze a povinné uvedení TMDB.
- **Terms of Service** (`terms.html`): provozovatel, účet (věk **15+**, vlastní e-mail, jeden účet na osobu),
  **pravidla komunity** (žádné urážlivé nicky ani obcházení čísly a symboly, žádné vydávání se za jiné nebo za admina,
  žádné boty a falešné účty, žádné útoky), moderace (reset nicku, skrytí profilu, smazání účtu i bez upozornění),
  data, TMDB, „as is“, změny, české právo, kontakt.
- **Zásady ochrany soukromí** přepsané: kdo aplikaci provozuje, co přesně se ukládá (včetně údajů, které si při přihlášení
  Googlem uloží Supabase, a záznamů o přihlášení s IP adresou), jak jsou data propojená (náhodné ID, e-mail jen pro
  přihlášení, propojení účtů se stejným e-mailem), kdo co vidí (admin vidí seznam účtů s e-mailem), proč, jak dlouho,
  práva (přístup, oprava, výmaz, stížnost u ÚOOÚ), věk.
- **Souhlas při registraci** – povinné zaškrtnutí „I am at least 15 and I agree to the Terms of Service and the Privacy
  Policy“; pod tlačítkem Google věta, že pokračováním uživatel souhlasí (účet z Googlu vzniká bez formuláře).
- Provozovatel, kontakt a minimální věk na jednom místě v `config.js` (`OPERATOR_NAME`, `CONTACT_EMAIL`, `MIN_AGE`);
  kontakt je i ve statických stránkách a v patičce `index.html`.

#### Rozhodnutí ve fázi 20
- **Kontakt `mymoviediary.support@gmail.com`** – samostatný Gmail jen pro aplikaci (osobní e-mail se nezveřejňuje);
  stejný účet poslouží ve V2.4 jako odesílatel mailů (SMTP). Adresa typu `support@…` by vyžadovala vlastní doménu.
- **Podepsáno „Adam Kopecký (Kopejdos)“** – u podmínek je vhodné uvést, kdo službu provozuje.
- **Minimální věk 15 let** – hranice pro souhlas se zpracováním osobních údajů online v Česku.
- **Terms a Privacy jako statické stránky** (ne obrazovky aplikace) – fungují bez JavaScriptu a mají stálou adresu
  pro nastavení přihlášení přes Google (Branding → Terms of service).
- **Souhlas se neukládá do databáze** – registrace bez zaškrtnutí neprojde; případné ukládání data souhlasu později.

### Fáze 21 – nicky a moderace ✅ (6. 11. 2026) – **V2.3**
- **Filtr nicků v databázi** (migrace `20261106000000_nickname_moderation.sql`): tabulka `blocked_words`,
  normalizace nicku (malá písmena, čísla a znaky za písmena, bez `_` `-`, sloučená opakovaná písmena) a trigger
  při každém uložení nicku – nedá se obejít voláním API mimo web.
- **Výchozí seznam** – 57 slov: vulgarity a sexuální výrazy, nenávist a urážky, česká sprostá slova, vydávání se za
  správce / aplikaci (admin, moderator, support, mymoviediary…).
- **Registrace** – web nick předem ověří (`is_username_allowed`) a ukáže hlášku; kdyby se kontrola obešla, účet
  vznikne s automatickým nickem a uživatel si musí zvolit jiný. Totéž při obsazeném nicku (dřív by registrace spadla).
- **Profil** – změna na zakázaný nick skončí srozumitelnou hláškou.
- **Admin → Nicknames** (`#/admin/words`) – seznam slov, přidání (anywhere / whole nickname), odebrání.
- **Admin → Users** – štítek **⚠ Nickname breaks the rules** a tlačítko **Reset nickname** (automatický nick +
  skrytý veřejný profil; uživatel si při dalším otevření musí zvolit nový).
- **Delete my account** na profilu – potvrzení opsáním vlastního nicku; nová Edge Function `account` smaže účet
  přes admin API (profil, zhlédnutí a watchlist zmizí díky `on delete cascade`). Správce se takhle smazat nemůže.

#### Rozhodnutí ve fázi 21
- **Dva režimy slova** – `contains` pro jednoznačná slova, `exact` pro ta, která jsou součástí běžných slov
  (rape → grape, pica → Picasso, dick → Dickens, cum → document, anal → canal, mod → modern).
- **Slova jako „gay“ nebo „furry“ se neblokují** – sama o sobě nejsou urážlivá a blokovala by běžné uživatele;
  nevhodné kombinace řeší admin resetem nicku.
- **Správci se neoznačují** – účet „admin“ vznikl před zavedením pravidel (rezervované slovo).
- **Smazání účtu přes Edge Function, ne SQL** – oficiální admin API Supabase uklidí i relace a propojené identity.
- **Žádný filtr není dokonalý** – kombinace: seznam slov + pravidla v Terms + reset nicku + smazání účtu.

### Fáze 22 – e-mail ✅ (6. 11. 2026) – **V2.4**
- **Vlastní SMTP** – maily odchází z `mymoviediary.support@gmail.com` (Gmail + heslo aplikace), limit 30 / hod;
  **Confirm email** zapnuté. Nastavení v setup.md (6b).
- **Šablony v designu MMD** (`supabase/templates/`): potvrzení registrace, obnova hesla (připravená pro V2.5),
  změna e-mailu – tmavá hlavička s klapkou, mosazné tlačítko, oslovení nickem, záložní odkaz, patička s důvodem
  mailu a kontaktem. Tabulkové rozložení a styly přímo v HTML (jinak by je e-mailové programy ignorovaly).
- **Návrat z odkazu v mailu:** ve stejném prohlížeči rovnou přihlášení + „Email confirmed – welcome…“; v jiném
  prohlížeči (PKCE) hláška „Email confirmed! Now sign in.“ a formulář přihlášení; vypršený / použitý odkaz →
  srozumitelná hláška a přihlášení (chyba v `?…` i v `#…`, adresa se uklidí).
- **Nepotvrzený e-mail při přihlášení** – „Please confirm your email first“ místo obecné chyby, i u nicku; tlačítko
  **Resend confirmation email** (u nicku přes funkci `login`, jen se správným heslem, e-mail se neprozradí);
  po registraci obrazovka s adresou a tlačítkem pro znovuposlání. Limit Supabase 1 mail / 60 s → hláška „wait a minute“.

#### Rozhodnutí ve fázi 22
- **Gmail místo domény** – zdarma a hned; Supabase upozorňuje na horší doručitelnost (osobní schránka), pro pár
  uživatelů stačí. První mail u Adama skončil ve spamu (nový odesílatel + výchozí šablona), u kamaráda v doručené
  poště – vlastní šablona a historie odesílatele pomohou; při problémech doména + Resend.
- **Návrat z Googlu vs. z mailu** – oba přijdou s `?code=`; před odchodem na Google se uloží značka do
  sessionStorage, návrat bez ní = potvrzení e-mailu. Adresa se čte dřív, než ji knihovna Supabase zpracuje
  (`launchUrl` v `supabase.js`).
- **Resend u nicku jen po správném hesle** – jinak by šlo nickem zahlcovat cizí schránku; Supabase hlásí nepotvrzený
  e-mail až po ověření hesla, takže se nic neprozradí.

### Fáze 23 – hesla ✅ (6. 11. 2026) – **V2.5**
- **Forgot password?** na přihlášení → `#/forgot`: e-mail → odkaz pro nové heslo (šablona z V2.4). Odpověď je
  vždy stejná, ať účet existuje, nebo ne. U účtu z Googlu nápověda „použij Continue with Google“.
- **Návrat z odkazu** → `#/reset-password` s formulářem pro nové heslo; v jiném prohlížeči hláška „otevři odkaz ve
  stejném prohlížeči“ a formulář pro nový odkaz; vypršený odkaz → hláška a nový odkaz.
- **Change password** na profilu – nejdřív ověření současného hesla (nové přihlášení), pak změna; účet jen z Googlu
  si heslo může nastavit poprvé (*Set a password*) a pak se přihlašovat i e-mailem.
- **Pravidla hesla:** aspoň 8 znaků, písmeno i číslice – web (`passwordProblem`) i Supabase (Password requirements).
  Srozumitelné hlášky: krátké, slabé, stejné jako staré, špatné současné heslo, příliš častá žádost.

#### Rozhodnutí ve fázi 23
- **Obnova jen podle e-mailu, ne nicku** – odkaz musí vzniknout v prohlížeči uživatele (PKCE); serverová funkce
  by ho vytvořila jinde a odkaz by nefungoval. Nick se navíc nesmí prozradit spojením s e-mailem.
- **Rozpoznání obnovy hesla** – knihovna Supabase po výměně kódu vyšle `PASSWORD_RECOVERY` (typ uložený u PKCE
  verifieru jako `/recovery`); posluchač je zaregistrovaný hned při načtení modulu, protože událost přichází se
  zpožděním po startu. Značka `?reset=1` v adrese odkazu navíc pozná odkaz i v jiném prohlížeči.
- **Ověření současného hesla před změnou** – kdo si nechá otevřený počítač, nezmění heslo jen tak.
- **Kontrola uniklých hesel (HaveIBeenPwned)** je v Supabase jen v placeném plánu – nepoužívá se.

### Fáze 24 – CAPTCHA ✅ (6. 11. 2026) – **V2.6**
- **Cloudflare Turnstile** (`web/js/captcha.js`) ve všech formulářích, které posílají heslo nebo e-mail: registrace,
  přihlášení (e-mailem i nickem), Forgot password, Resend confirmation (přihlášení i obrazovka po registraci) a
  Change password v profilu (ověření současného hesla je přihlášení).
- Režim **interaction-only** – většinou neviditelný; políčko „Verify you are human“ jen při podezření.
- Token platí jednou → po každém odeslání `reset()` a widget si na pozadí vezme nový.
- Skript Cloudflare se načítá jen na stránkách s formulářem; v profilu až po kliknutí do karty změny hesla.
- **Funkce `login`** ověřuje token sama (`TURNSTILE_SECRET_KEY`) před dohledáním nicku.
- **Forgot password:** e-mail se předvyplní z pole na přihlášení; zadaný nick → upozornění „zadej e-mail toho účtu“.
  Formulář nového hesla ukazuje rámeček **Account: nick + e-mail**, ať je jasné, čí heslo se mění.
- Zásady ochrany soukromí: nová sekce *Bot protection* (Cloudflare zpracovává IP a údaje o prohlížeči).

#### Rozhodnutí ve fázi 24
- **Turnstile místo hCaptcha / reCAPTCHA** – zdarma, bez skládaček s obrázky, bez reklamních cookies; Supabase ho
  podporuje přímo (Attack Protection).
- **Token ověřuje i funkce `login`** – Supabase Auth u požadavků se serverovým klíčem (service_role) CAPTCHA
  přeskakuje, takže bez vlastní kontroly by přihlášení nickem ochranu obcházelo.
- **Bez klíče = vypnuto** – prázdný `TURNSTILE_SITE_KEY` / chybějící `TURNSTILE_SECRET_KEY` ochranu vypne;
  díky tomu jde nasadit nejdřív web a funkci a teprve pak CAPTCHA zapnout v Supabase (opačné pořadí by
  zablokovalo přihlašování).
- **Žádná kontrola „nick a e-mail k sobě nepatří“ u obnovy hesla** – odkaz přijde jen do schránky zadaného
  e-mailu, cizí heslo tak změnit nejde. Hláška o nesouladu by naopak komukoli umožnila zjistit, jaký e-mail má
  který veřejný nick. Srozumitelnost řeší předvyplnění e-mailu a rámeček s účtem.

### Fáze 25 – optimalizace, 2. kolo ✅ (6. 11. 2026) – **V2.7**
- **Odlehčená knihovna Supabase** `web/vendor/supabase-lite-2.119.0.min.js`: sestavená ze stejné verze
  supabase-js, ale Realtime, Storage a Functions klient jsou nahrazené prázdnými třídami
  (`scripts/vendor/build.mjs` + `stubs.js`). 225 → 134 kB, po kompresi 59 → 34 kB. Přihlášení a dotazy do
  databáze jsou beze změny (stejný kód knihovny).
- **Minifikace při nasazení** – krok *Minify JavaScript and CSS* v `.github/workflows/deploy-pages.yml`
  (esbuild, každý soubor zvlášť). JS při startu po kompresi ~43 → ~22 kB, CSS 13 → 9 kB.
- **Inter bez `preload`** – 48 kB písma už nesoupeří o linku s moduly aplikace; text se na první návštěvě
  na okamžik ukáže systémovým písmem. Přednačítá se jen malé písmo nadpisů (Chakra Petch 700).
- Service worker `mmd-v3` – stará mezipaměť (s původní knihovnou) se smaže.

**Měření** (telefon 412 px, CPU 4×, 1,6 Mb/s + 150 ms, gzip jako GitHub Pages, přihlášený uživatel, 5 běhů):

| | FCP | LCP | CLS |
|---|---|---|---|
| V2.6 | 848 ms | 1643 ms | 0 |
| + odlehčená knihovna | ~830 ms | ~1560 ms | 0 |
| + minifikace | 749 ms | 1445 ms | 0 |
| + Inter bez preload (**V2.7**) | **610 ms** | **1348 ms** | 0 |

#### Rozhodnutí ve fázi 25
- **Minifikace až v GitHub Actions, ne v repozitáři** – v repozitáři zůstává čitelný kód s českými komentáři
  (pravidlo „bez build kroku“ platí pro vývoj: soubory z `web/` jdou dál otevřít přímo v prohlížeči). Nevýhoda:
  chyby v konzoli na živém webu ukazují zmenšený kód – při ladění pustit web lokálně ze zdrojáků.
- **Bez spojování modulů do jednoho souboru (bundling)** – změnilo by názvy souborů, seznam pro service
  worker a líné načítání obrazovek; zisk by byl malý (HTTP/2 stahuje moduly souběžně).
- **Prázdné náhrady místo vlastního klienta** – vlastní obal nad auth-js a postgrest-js by ušetřil o pár kB
  víc, ale chování přihlášení (obnova tokenu, hlavičky) by se muselo psát znovu. Takhle běží původní kód
  supabase-js.
- **Kapitola V2.x je tímto uzavřená.** Správcovský klíč `MMD_ADMIN_KEY` vyměněn (6. 11.). Pokračuje kapitola V3.x.

### Fáze 26 – organizace kolekcí 1: zobrazení ✅ (6. 11. 2026) – **V3.0.1**
- **Tři pohledy na kolekci** (`views/universe.js`): **Release order** (výchozí, má ho každá kolekce, nadpisy
  z `group_label`), **Story order** (jen když je vyplněné `story_order`) a **By series** (jen když má aspoň jeden
  film `franchise`). Přepínač ukazuje jen dostupné pohledy; volba se pamatuje (`prefs` – klíč `order`), kolekce
  bez zvoleného pohledu ukáže Release.
- **By series:** skupiny v pořadí svého prvního filmu, uvnitř podle roku; filmy bez série ve skupině
  **Standalone** na konci.
- **Nové sloupce** `universe_items.franchise` a `universe_items.label` (migrace
  `20261106100000_collection_views.sql`), v seedu pole `franchise` a `label`, import je ukládá, admin panel má
  u filmu pole **Series** a **Label** (dosavadní „Group“ se jmenuje **Section**).
- **Popisek** se ukazuje nad názvem filmu v seznamu i v kartě Up next (Episode IV – A New Hope…).
- **Hledání najde i série** – sekce *Series in collections* („Cars“ → *Pixar › Cars*); odkaz
  `#/collection/<slug>?view=groups&group=<série>` otevře kolekci v pohledu By series a posune ji na sérii.
- **Cesty na přehledu až na konci** (`KIND_ORDER = series, studio, genre, path`).
- **Ukázková data:** MCU po hrdinech (Iron Man, Hulk, Thor, Captain America, The Avengers, Guardians…;
  Black Widow, Eternals, Shang-Chi… jako Standalone), Star Wars s čísly epizod a série *Skywalker Saga*
  (oddíly Skywalker Saga / Standalone se v pořadí vydání střídaly – přesunuté do By series).

#### Rozhodnutí ve fázi 26
- **Dva samostatné údaje místo jednoho:** `group_label` = oddíly v čase (Release), `franchise` = série (By series).
  U MCU dávají smysl obojí (Phase 1–6 i Iron Man / Thor…), u Disneyho éry i série.
- **Pořadí skupin podle prvního filmu**, ne abecedně – odpovídá tomu, jak série vznikaly (Iron Man před Thorem).
- **Odkaz z hledání neukládá zvolený pohled** – po otevření z hledání se ukáže By series, ale zapamatovaná
  volba uživatele zůstane, dokud sám neklikne.

### Fáze 27 – organizace kolekcí 2: obsah ✅ (6. 11. 2026) – **V3.0.2**
- **Série (By series)** v seedu: Pixar (Toy Story, Monsters Inc., Finding Nemo, The Incredibles, Cars, Inside Out),
  DreamWorks (Shrek, Spirit, Madagascar, Kung Fu Panda, How to Train Your Dragon, The Croods, Trolls, The Boss Baby,
  The Bad Guys), Disney (Fantasia, Winnie the Pooh, The Rescuers, Wreck-It Ralph, Frozen, Zootopia, Moana,
  Live-action remakes), X-Men (X-Men, Wolverine, Deadpool), Spider-Man (Raimi trilogy, The Amazing Spider-Man,
  MCU, Spider-Verse, Sony's Spider-Man Universe), Alien (Alien, Alien vs. Predator, Prequels), Asterix (Animated,
  Live-action), Conjuring (The Conjuring, Annabelle, The Nun). Filmy bez série → *Standalone*.
- **Oddíly v Release zůstaly tam, kde jdou po sobě** (MCU Phase 1–6, Disney éry, Pixar a DreamWorks po
  desetiletích, Halloween, Batman, Harry Potter / Fantastic Beasts…). Kde se v pořadí vydání střídaly (X-Men,
  Spider-Man, Alien, Asterix), přesunuly se do By series.
- **Popisky:** Star Wars epizody (V3.0.1), Spin-off / Prequel / MCU crossover / Live-action remake (stejný název
  jako animák) / Director's cut / Pre-Ghibli / Co-production – místo dřívějších jednofilmových „oddílů“.
- **Kolekce Shrek zrušena** (migrace `20261106110000_remove_shrek_collection.sql`) – filmy jsou v DreamWorks › Shrek;
  zhlédnutí a watchlist zůstávají.
- **Cesty přepsané** – pořadí už neodpovídá roku vydání:
  - *MCU Essentials* – v pořadí příběhu podle Kamenů nekonečna (Captain America: The First Avenger první),
  - *Star Wars: First Watch* – IV, V, pak prequely jako flashback (I–III) a Rogue One, VI, sequely,
  - *Superhero Hall of Fame* – po hrdinech (Spider-Man → MCU → Batman → X-Men → DC),
  - *Animation Essentials* – od rodinných hitů přes klasiku Disney a Ghibli po Spider-Verse,
  - *Horror 101* – od zábavných vstupních hororů (Scream) po nejtěžší (The Exorcist, Hereditary), klasika cestou,
  - *Fantasy Starter* – pořadí už bylo vlastní (rampa k Pánovi prstenů), beze změny.

### Fáze 28 – kontrola existujících kolekcí ✅ (6. 11. 2026) – **V3.1.1**
Pravidlo: do kolekce patří každý **film**, který s ní aspoň trochu souvisí; okrajové kusy jako **volitelné**
(nepočítají se do postupu) a s popiskem. Doplněno 29 filmů:
- **Batman** – celá historie: Burton & Schumacher (1989–1997), Dark Knight Trilogy, The Batman (+ Part II, 2028);
  volitelně Batman (1966), Mask of the Phantasm, The Lego Batman Movie, Joker a Joker: Folie à Deux.
  Kolekce přešla z oddílů na série (By series).
- **Middle-earth** – volitelně klasické animované filmy (The Hobbit 1977, The Lord of the Rings 1978, The Return
  of the King 1980) + The Hunt for Gollum (2027); přešla na série (The Lord of the Rings / The Hobbit / Animated).
- **Star Wars** – volitelně TV filmy (Holiday Special, dva filmy o Ewocích) + Star Wars: Starfighter (2027).
- **Wizarding World** – volitelně Return to Hogwarts (oddíl Specials).
- **Studio Ghibli** – volitelně The Castle of Cagliostro (Miyazaki před založením studia, popisek Pre-Ghibli).
- **Disney** – hrané remaky The Jungle Book (1994), 101 a 102 Dalmatians, Christopher Robin; Frozen III (2027).
- **Ohlášené filmy** – Avengers: Secret Wars, Spider-Man: Beyond the Spider-Verse, Man of Tomorrow (DCU),
  Shrek 5 (vše 2027). Import je přeskočí a nahlásí jako *upcoming*; další import je doplní sám.
- Dvojznačné názvy mají připnuté TMDB ID (Batman 1966 / 1989, The Hobbit 1977, The Jungle Book 1994…).

#### Rozhodnutí ve fázi 28
- **Žánrové výběry (horory) se nedoplňují** – jsou to kurátorské výběry, ne úplné série; případné rozšíření ve V3.1.2.
- **Disney jen kánon studia + hrané remaky** – pokračování přímo na video (Lion King II, Aladdin a další) by
  kolekci zdvojnásobila; zatím ne.
- **Marvel mimo MCU** (Hulk 2003, Blade, Fantastic Four 2005, Daredevil, Ghost Rider…) do MCU nepatří – kandidát na
  novou kolekci ve V3.1.2. Stejně tak **Predator** (souvisí s Alien vs. Predator).
- Seriály (She-Hulk, Andor, The Mandalorian…) se nepřidávají – viz kapitola V4.x.
- **Postup se může změnit:** kdo měl dokončený Batman (4 filmy), teď uvidí 6 povinných – nové filmy se počítají.

### Fáze 29 – dvouvrstvý filtr ✅ (6. 11. 2026) – **V3.1.2**
- **Přehled kolekcí má dvě vrstvy filtru** (`views/universes.js`): nahoře záložky **druhu** (All / Series / Studios /
  Genre picks / Paths), pod nimi pilulky **žánru**. Počty v jedné vrstvě se počítají podle volby ve druhé, prázdné
  volby se skryjí (zvolená zůstává vidět). Obě volby se pamatují (`prefs`: `kind`, `category`); kombinace bez
  výsledku nabídne „Show all collections“.
- **Kategorie** (migrace `20261106120000_categories_v2.sql`, stejně v seedu): Superhero · **Sci-fi** · **Fantasy** ·
  Animation · Action & Adventure · **Comedy** · **Crime & Thriller** · Horror. Fantasy: Wizarding World,
  Middle-earth, Fantasy Starter, Piráti z Karibiku, Ghibli; Comedy: Asterix, Horror Comedy; Crime & Thriller:
  Fast & Furious, Psychological, Giallo.

#### Rozhodnutí ve fázi 29
- **Druh jako záložky, žánr jako pilulky** – dvě vrstvy musí být na první pohled odlišné.
- **Žánrové výběry mimo horory jen tematické** (Time Travel, Heist…) – obecná kolekce „Action“ by byla nekonečná.
- **Verze V3.1.2–V3.1.5 místo čtyřmístných** (3.1.1.1) – přehlednější.

**Oprava po vydání V3.1.2 – širší stránka a zalamování žánrů (6. 11.):**
- Na počítači se poslední pilulka žánru (Crime & Thriller) schovávala za okraj → od šířky 720 px se pilulky
  **zalamují** na další řádek; na telefonu zůstává posouvání do strany (dotyk).
- **Širší obsah na velkých monitorech** (`--content-width`): do 1440 px 1140 px, od 1440 px **1320 px**, od 1700 px
  **1480 px** – zhruba polovina prázdného okraje na každé straně; víc karet na řádek. Telefon a tablet beze změny.
- Poznámka: po nasazení ukáže první načtení ještě starou verzi z offline mezipaměti (service worker) – nová se
  stáhne na pozadí, stačí obnovit stránku dvakrát (Ctrl+Shift+R). Úprava service workeru (síť jako první u JS/CSS)
  zapsána do Drobností.

### Fáze 30 – velká studia ✅ (6. 11. 2026) – **V3.1.3**
Deset nových studií (416 položek, filmy se sdílí s ostatními kolekcemi). Všechna mají v Release oddíly po
desetiletích a v By series série studia:
- **Marvel** (85) – *všechny filmy podle Marvelu*: MCU, X-Men (Fox), Spider-Man (Sony: Raimi + Amazing),
  Spider-Verse, Sony's Spider-Man Universe a filmy před MCU (Blade, Daredevil + Elektra, Hulk 2003, The Punisher,
  Fantastic Four 2005/2007/2015, Ghost Rider); volitelně Howard the Duck, Captain America (1990), Man-Thing,
  Big Hero 6.
- **DC** (50) – klasický Superman (1978–2006, Supergirl jako volitelný spin-off), všichni Batmani (Burton & Schumacher,
  Dark Knight Trilogy, The Batman), DCEU, DCU, Joker a samostatné (Catwoman, Constantine, Watchmen, Jonah Hex,
  Green Lantern…); okrajové (Swamp Thing, Steel, V for Vendetta, animované) volitelně.
- **Lucasfilm** (30) – Star Wars, Indiana Jones (5), American Graffiti, Howard the Duck, Labyrinth, Willow, Tucker,
  Red Tails, Strange Magic.
- **Illumination** (17) – Despicable Me + Minions, The Secret Life of Pets, Sing, Super Mario, The Lorax, The Grinch…
- **Sony Pictures Animation** (21) – Hotel Transylvania, Cloudy with a Chance of Meatballs, Angry Birds, Spider-Verse,
  KPop Demon Hunters, GOAT…
- **Blue Sky Studios** (13) – Ice Age, Rio, Robots, Epic, Ferdinand… (studio zavřené 2021).
- **Laika** (6) – Coraline, ParaNorman, The Boxtrolls, Kubo, Missing Link, Wildwood (2026).
- **Aardman** (10) – Wallace & Gromit, Chicken Run, Shaun the Sheep, Arthur Christmas, Early Man…
- **Warner Bros.** (148) – *velké série + zásadní filmy* (celý katalog by měl tisíce titulů): Wizarding World,
  Middle-earth, DC (bez filmů jiných distributorů – Batman 1966, Supergirl, Swamp Thing), The Matrix, MonsterVerse,
  Dune, Mad Max (od Mad Max 2), Lethal Weapon, Ocean's, Sherlock Holmes, The Hangover, Gremlins, Beetlejuice,
  Space Jam, The Lego Movie, It, Conjuring, Final Destination, Mortal Kombat + klasika a hity (Casablanca, The Exorcist,
  Blade Runner, Goodfellas, Inception, Barbie, Sinners…).
- **Jerry Bruckheimer Films** (42) – na přání kvůli **Armageddonu** (1998: produkce Bruckheimer, distribuce
  Touchstone = Disney): Top Gun, Bad Boys, Beverly Hills Cop, Piráti z Karibiku, National Treasure, The Rock,
  Con Air, Pearl Harbor, Black Hawk Down, F1…
- Ohlášené filmy (Avengers: Secret Wars, Beyond the Spider-Verse, Man of Tomorrow, The Batman Part II,
  Starfighter, Minions 3) import zatím přeskočí jako *upcoming*.

#### Rozhodnutí ve fázi 30
- **Studio = celý katalog, série = skupiny** – Marvel není kopie MCU, DC není kopie DCEU; samostatné série
  (MCU, X-Men, Batman…) zůstávají pro ty, kdo sledují jen jednu.
- **Spoluprodukce ve více studiích** – Chicken Run, Were-Rabbit a Flushed Away jsou v DreamWorks i v Aardmanu,
  Arthur Christmas v Sony i v Aardmanu, Spider-Verse v Marvelu, Spider-Manovi i Sony (zhlédnutí se počítá všude).
- **Armageddon → Jerry Bruckheimer Films, ne Touchstone** – Touchstone je jen značka Disneyho pro filmy pro dospělé;
  Bruckheimer je produkční studio s jasným rukopisem a slavnými sériemi.
- **Warner Bros. jako výběr, ne úplný katalog** – série + filmy, které definovaly studio; další se dají přidat.
- Doplňování dalších studií (Universal, Paramount, Blumhouse, A24…) později spolu s novými filmy.

### Fáze 31 – tematické žánrové výběry ✅ (6. 11. 2026) – **V3.1.4**
- **8 nových výběrů** (13–17 filmů): **Time Travel**, **Space Adventures**, **Cyberpunk & Dystopia** (Sci-fi),
  **Heist Movies** (Crime & Thriller + Action), **Martial Arts**, **80s Action** (Action & Adventure),
  **War Movies** (nová kategorie **War**) a **Christmas Movies** (nová kategorie **Family** + Comedy; s Třemi oříšky
  pro Popelku a Smrtonosnou pastí jako volitelnou – „Is it a Christmas movie?“).
- **Ruční obal karty:** film v seedu může mít `"cover": true` (import to bere před „prvním povinným filmem“).
  Nastaveno u studií, kde by obalem byl nevýrazný první film: Marvel → Avengers: Endgame, DC → The Dark Knight,
  Warner Bros. → The Matrix, Lucasfilm → Star Wars, Jerry Bruckheimer → Armageddon, Ghibli → Spirited Away,
  DreamWorks → Shrek, Sony → Into the Spider-Verse, Illumination → Minions; a u všech nových výběrů.
- Migrace `20261106130000_categories_war_family.sql` (kategorie Family a War) – spustit **před** importem.

#### Rozhodnutí ve fázi 31
- **Témata místo obecných žánrů** (Time Travel, ne „Sci-fi“) – výběr pak něco říká a dá se dokončit.
- **AI & Robots vynecháno ve prospěch War Movies** – tři sci-fi výběry stačí, válečné filmy rozšiřují nabídku.
- Christmas Movies jsou žánrový výběr, ne série – dávají smysl celoročně ve filtru Family.

### Fáze 32 – nové série ✅ (6. 11. 2026) – **V3.1.5**
25 nových sérií (167 položek) podle standardu V3.0 – série uvnitř kolekce, popisky, pořadí příběhu, okrajové
filmy volitelně:
- **James Bond** (25 oficiálních + volitelně Casino Royale 1967 a Never Say Never Again; By series podle herců),
  **Mission: Impossible** (8), **John Wick** (4 + Ballerina), **Indiana Jones** (Story: Temple of Doom jako prequel),
  **The Matrix** (+ The Animatrix volitelně), **Terminator**, **Rocky & Creed**, **Back to the Future**, **Die Hard**,
  **The Hunger Games** (Katniss + prequely, Story order; Sunrise on the Reaping 2026), **The Twilight Saga**,
  **Planet of the Apes** (původní série, reboot; Burtonův remake volitelně), **Transformers** (Bay, nová éra,
  animované), **Star Trek** (TOS, TNG, Kelvin; Section 31 volitelně), **Bourne**, **Men in Black**, **Ghostbusters**
  (reboot 2016 volitelně), **Predator** (Story order od Killer of Killers po Badlands; AvP volitelně), **Rambo**,
  **The Godfather**, **Knives Out**, **Paddington**, **Kingsman** (Story: The King's Man jako prequel), **Jumanji**
  (Zathura volitelně), **The Karate Kid** (původní série + Dre Parker a Legends).
- Nová kategorie **Drama** (migrace `20261106140000_category_drama.sql`) – Rocky & Creed, The Godfather.
- Stejné názvy v jedné kolekci mají připnuté TMDB ID (Casino Royale 1967/2006, Ghostbusters 1984/2016,
  Planet of the Apes 1968/2001, The Karate Kid 1984/2010) + Ballerina (v TMDB „From the World of John Wick: Ballerina“).

#### Rozhodnutí ve fázi 32
- **Série ze studií zůstávají i samostatně** (Indiana Jones je v Lucasfilmu, Matrix ve Warner Bros.) – kdo sleduje
  jen jednu sérii, nechce procházet celé studio.
- **Jumanji 3 (prosinec 2026) zatím ne** – název ani datum nejsou potvrzené; doplní se při další kontrole.
  *(Doplněno ve V3.3 jako Jumanji: Open World.)*
- **Kapitola rozšiřování V3.1 je tímto hotová** – pokračuje V3.2 (hodnocení).

**Oprava k V3.1.5 – nová verze hned po nasazení:** service worker (`web/sw.js`, mezipaměť `mmd-v4`) bere JS, CSS
a ikony **ze sítě jako první** (limit 2,5 s, offline / pomalá síť → uložená verze). Dřív je vracel hned z mezipaměti
a nová verze (třeba číslo verze v patičce) se ukázala až po druhém obnovení. Neměnné soubory s verzí v názvu
(vendor/, fonts/) zůstávají jen z mezipaměti; offline režim funguje stejně. Hláška „update-available“
s tlačítkem Reload se už nepoužívá. (Změněno ve V4.11 – viz *Fáze 54*.) Jednorázově: po nasazení téhle opravy je potřeba obnovit ještě naposledy dvakrát.

### Fáze 33 – hodnocení ✅ (6. 11. 2026) – **V3.2**
- **0,5–5 ★ po půlkách** (tabulka `ratings`, score 1–10). Migrace `20261106150000_ratings.sql` – RLS ověřené na
  lokálním Postgresu (cizí hodnocení nejde číst, měnit ani vložit; score mimo 1–10 neprojde; anon nevidí tabulku,
  jen průměry).
- **Detail kolekce:** u filmu pilulka **průměru uživatelů MMD** („★ 4.2 · 12“, vidí i nepřihlášení) a u viděného filmu
  tlačítko **☆ Rate** / **★ 4.5**. Editor se otevře pod řádkem přes celou šířku: 5 hvězd, každá se dvěma půlkami
  (myš, dotyk i klávesnice – Tab + Enter, Escape zavře), náhled při najetí, **Remove rating**. Uložení je
  optimistické, průměr se po uložení obnoví. Průměry se načítají až po vykreslení stránky.
- **Statistiky:** dlaždice **Average rating**, panel **Top rated** (8 nejlépe hodnocených s hvězdičkami) a
  **Your ratings** (rozložení 0,5–5 ★).
- Nové soubory `web/js/ratings.js` (data) a `web/js/views/rating.js` (hvězdičky).

#### Rozhodnutí ve fázi 33
- **Hodnotit jde jen viděný film** (pravidlo webu, ne databáze) – kdo smaže poslední zhlédnutí, hodnocení mu zůstane
  a může ho dál měnit.
- **Ukládá se 1–10, ne 0,5–5** – celé číslo, žádné zaokrouhlovací chyby.
- **Průměr veřejný, jednotlivá hodnocení soukromá** – na veřejném profilu zatím nejsou; přijdou s porovnáním
  s kamarádem (V3.4).
- **Průměr se ukazuje už od 1 hlasu** (s počtem hlasů vedle) – u malé komunity by vyšší práh skryl skoro vše.

### Fáze 34 – Co dneska? + Coming soon ✅ (6. 11. 2026) – **V3.3**
- **What to watch today?** nahoře na přehledu přihlášeného uživatele (nahradil kartu *Continue watching*) – tři karty:
  1. **From your watchlist** – náhodný vydaný a neviděný film z watchlistu,
  2. **Up next** – další neviděný film v rozkoukané kolekci; napoprvé v té, kde uživatel viděl film naposledy
     (= dřívější Continue watching), po Shuffle v jiné rozkoukané kolekci,
  3. **Explore something new** – kolekce, kterou ještě nezačal, vybraná podle **oblíbených žánrů**: každá kategorie
     má váhu podle počtu viděných filmů v jejích kolekcích; série a cesta začíná prvním filmem, studio a žánrový výběr
     nabídne náhodný film. Popisek „Because you watch Horror“ (nebo „Something different“, když žádný žánr nesedí).
- **Shuffle** nabídne jiné tři filmy (už ukázané přeskočí, dokud jsou jiné). Výběr je **náhodný na den** – generátor
  se semínkem z data a ID uživatele, takže po obnovení stránky zůstanou stejné tipy.
- Karta Up next / watchlist má **+ Mark as watched**, Explore **☆ Watchlist** a **Open →**. Úplný nováček (nic neviděl,
  prázdný watchlist) dostane dál uvítací kartu.
- Logika v `web/js/today.js` (čistá, bez vykreslování), vykreslení `web/js/views/today.js`. Data se berou ze stejného
  seznamu filmů jako hledání (`fetchSearchData`, v mezipaměti) – žádná nová tabulka ani funkce v databázi.
- **Coming soon:** nový sloupec `universe_items.is_upcoming` (migrace `20261106160000_coming_soon.sql`), pohled
  `universe_progress` chystané filmy nepočítá. **Import** (`tmdb`) dřív nevydané filmy přeskočil; teď je uloží
  s `is_upcoming = true`, pokud je premiéra **nejpozději do konce roku letos + 5** (2031 → Avatar 5 se vejde).
  Vzdálenější nebo zrušené filmy jen vypíše v reportu (`skipped`), uložené chystané v `comingSoon`.
  *(Od V3.3.1 hranici počítá web a import ukládá všechny oznámené filmy – viz fáze 34b.)*
- **Detail kolekce:** oddíl **Coming soon** úplně dole – kartičky s plakátem (nebo velkým rokem premiéry, když plakát
  ještě není), datem, odpočtem do 60 dnů („in 35 days“) a sérií; přihlášený si film může dát do watchlistu.
  Číslo kolekce na přehledu ani postup se nemění.
- **Hledání** chystané filmy najde (pilulka „Coming 21 Dec 2029“, bez počítadla); **watchlist** u nich nemá
  *Mark as watched*; **statistiky a achievementy** je nepočítají; **admin** je vidí s pilulkou *Coming soon*.
- **Seed:** Avatar 4 (2029) a 5 (2031), Gatto (2027), Incredibles 3 (2028), Coco 2 (2029), Lilo & Stitch 2 (hraný, 2028),
  How to Train Your Dragon 2 (hraný, 2027), Jumanji: Open World (prosinec 2026), Fast X: Part 2 (2027).
  Opravy: *Minions 3* → **Minions & Monsters** (vyšlo 1. 7. 2026 – proto Illumination ukazovala 16 filmů místo 15),
  *The Batman Part II* → **2027** (přesunuto na říjen 2027).
- **Opravy mimo plán:** na telefonu šel přehled posouvat do strany (nevykreslené sekce kolekcí měly odhad šířky
  900 px – `contain-intrinsic-size` teď jen na výšku); text „Nothing left to watch here“ ve filtru neviděných
  přebíjel stejně pojmenovaný text přehledu (`filterEmpty` byl v `texts.js` dvakrát).
- Service worker `mmd-v5` (nové soubory v offline mezipaměti).

#### Rozhodnutí ve fázi 34
- **Co dneska? nahrazuje Continue watching**, místo aby byl další blok nad ním – „co vás čeká dál“ je přesně to, co
  Continue watching dělalo, dvakrát by se to opakovalo.
- **Tipy se počítají v prohlížeči**, ne v databázi – seznam filmů už web má kvůli hledání a výpočet je okamžitý;
  Shuffle tak nepotřebuje žádný dotaz na server.
- **Náhoda na den, ne při každém načtení** – tip se neztratí, když se uživatel vrátí na přehled.
- **Explore bere jen nezačaté kolekce** a žánry váží druhou mocninou – oblíbený žánr výrazně převáží, ale malá
  základní váha nechá občas prostor i pro něco úplně jiného.
- **Chystaný film = položka kolekce s příznakem**, ne zvláštní tabulka – po premiéře ho další import jen přepne na
  běžný film (zhlédnutí, watchlist i hodnocení zůstanou na stejném `tmdb_id`).
- **Horizont 5 let** podle zadání; datum z TMDB, a když ještě není, rozhodne rok ze seedu.
- ~~Po premiéře je potřeba import~~ – od V3.3.1 se film v den premiéry přepne sám (fáze 34b).

### Fáze 34b – stránka Coming soon + automatika ✅ (6. 11. 2026) – **V3.3.1**
- **Nová záložka Coming soon** v hlavičce (pro všechny, i nepřihlášené; na telefonu ikona kalendáře) →
  `#/coming-soon` (`web/js/views/upcoming.js`). Jeden seznam všech chystaných filmů ze všech kolekcí, **nejbližší
  premiéra nahoře**, rozdělený **po čtvrtletích** (*October – December 2026 · Q4*, *January – March 2027 · Q1*…),
  filmy bez data na konci (*Date to be announced*). Řádek: plakát (nebo velký rok), název, datum s odpočtem,
  barevné odkazy na kolekce (série první), ☆ watchlist pro přihlášené. Bez filtrů.
- **Hranice 5 let počítá web** podle dnešního data, po celých rocích: v roce 2026 se ukazuje vše do konce roku 2031,
  1. 1. 2027 přibude celý rok 2032 – samo, bez importu (`comingSoonLastYear()` v `data.js`). Import (`tmdb`) proto
  ukládá **všechny** oznámené filmy, přeskočí jen zrušené. Filmy za hranicí vidí jen admin.
- **V den premiéry se film přepne sám:** chystaný = `is_upcoming` **a** premiéra je až po dnešku (nebo bez data).
  Stejné pravidlo má pohled `universe_progress` (migrace `20261106170000_coming_soon_auto.sql`) i web
  (`isUpcoming()` v `data.js`) – film se v den premiéry začne počítat do postupu a jde označit jako viděný.
  Import pak jen obnoví údaje z TMDB (délka, plakát) a srovná příznak.
- **Seed:** *How to Rob a Bank* (David Leitch, 13. 11. 2026) do **Heist Movies**.
- Hlavička na nejužších telefonech (≤ 360 px) má menší mezery, ať se nepřihlášenému vejde i Register.
- Service worker `mmd-v6`.

#### Rozhodnutí ve fázi 34b
- **Stránka bez filtrů** – kdo chce jen Marvel nebo jednu sérii, otevře kolekci (oddíl Coming soon dole); tady jde
  o přehled „co vychází“.
- **Čtvrtletí místo měsíců** – měsíců by bylo moc a většinou s jedním filmem.
- **Hranice po celých rocích**, ne den po dni – jednodušší a stejně se posouvá sama.
- **Data jsou z TMDB = hlavní (většinou americká) premiéra**, ne česká – rozdíl bývá den až pár týdnů.

**Oprava V3.3.2 – chystaný film podle data:** *Hunger Games: Sunrise on the Reaping* měl v TMDB 6. 11. stav
„Released“, ale premiéru 18. 11. – import ho uložil jako vydaný (v seznamu filmů s délkou, ne v Coming soon).
Teď rozhoduje **datum premiéry**: se známým datem je film chystaný, dokud premiéra nebyla (stav z TMDB se ignoruje);
bez data rozhodne příznak `is_upcoming`. Pravidlo má pohled `universe_progress` (migrace
`20261106180000_coming_soon_by_date.sql`) i web (`isUpcoming()`); import nastaví příznak i podle data. Stránka
Coming soon se proto skládá ze stejného seznamu filmů jako hledání (dotaz jen na `is_upcoming` by takový film minul).
Opraví se hned po migraci a nasazení webu, bez importu.

### Fáze 35 – přátelé ✅ (6. 11. 2026) – **V3.4.1**
- **Vzájemné přátelství:** žádost → druhý ji přijme nebo odmítne; zrušit ho může kdokoli z dvojice. Když mi ten
  druhý už žádost poslal a já pošlu svoji, rovnou se přijme.
- **Bez veřejného profilu:** požádat jde i soukromý účet – najde se podle **přesného nicku** (formulář *Add a friend*
  nebo hledání). Cizí soukromý profil ukáže jen nick, „🔒 Private profile“ a tlačítko přátelství – žádná čísla.
  **Přátelé vidí profil toho druhého** (achievementy, statistiky) i když je soukromý. Veřejný profil dál slouží ke
  sdílení s ostatními lidmi; u soukromého profilu přítele se tlačítko *Share* schová.
- **Stránka `#/friends`** (třetí záložka u profilu: Achievements | Stats | **Friends**): přidání podle nicku, přijaté
  žádosti (Accept / Decline), seznam přátel (odkaz na profil, Remove s potvrzením přímo v řádku), odeslané žádosti
  (Cancel). **Odznak** s počtem žádostí v záložce i v rohu tlačítka s nickem v hlavičce – s žádostí vede nick
  rovnou na Friends. Žádosti se kontrolují po přihlášení a při přechodu mezi stránkami (nejvýš jednou za minutu).
- **Profil (`#/u/<nick>`):** tlačítko podle stavu – *+ Add friend*, *⏳ Request sent · Cancel request*,
  *Accept / Decline*, *✓ Friends* (klik → „Remove @nick from friends?“).
- **Hledání lidí:** veřejné profily a přátelé podle části nicku, soukromý účet jen podle přesného nicku;
  pilulka *✓ Friends* / *Request sent* / *Wants to be friends*.
- Migrace `20261106190000_friends.sql` – tabulka `friendships` (zápis jen přes funkce), funkce `send_friend_request`,
  `respond_friend_request`, `remove_friend`, `my_friends`, `search_people`, rozšířená `public_profile`.
  Ověřeno na lokálním Postgresu (přímý zápis do tabulky neprojde, cizí řádky nejsou vidět, nepřihlášený nemůže
  žádat ani vidět soukromý účet).
- Opravy mimo plán: na úzkém telefonu se zkracuje jen nick v hlavičce (odznaky se neusekávají).

#### Rozhodnutí ve fázi 35
- **Vzájemné, ne „follow“** – přátelství otevírá soukromý profil, musí s ním souhlasit oba.
- **Soukromý účet jen podle přesného nicku** – jinak by šlo procházet seznam všech účtů; kamarád ti nick řekne.
  Prozradí to jen, že účet s tím nickem existuje, nic víc.
- **Žádný chat ani zprávy** – jen seznam přátel a porovnání (V3.4.2).
- **Žádné ID účtů ven** – všechny akce podle nicku přes funkce v databázi.

### Fáze 36 – porovnání s kamarádem ✅ (7. 11. 2026) – **V3.4.2**
- **Stránka `#/compare/<nick>`** – tlačítko **⇄ Compare** na profilu (přihlášený, cizí profil, který vidí) a u každého
  přítele v seznamu Friends.
- **Hlavička:** obě iniciály, **shoda ve viděných filmech v %** (společné / všechny filmy, které viděl aspoň jeden),
  počet filmů a hodin každého, pruh *jen ty · oba · jen kamarád*.
- **Taste match** (jen u přátel): shoda v hodnocení u filmů, které hodnotili oba (100 % = stejně, 0 % = rozdíl
  4,5 ★), od 3 společně hodnocených filmů; seznamy **You both loved** (oba od 4 ★) a **Biggest differences**
  (rozdíl aspoň 1,5 ★).
- **@kamarád recommends:** filmy, které viděl jen on – s hodnocením od 4 ★ (přítel), u veřejného profilu bez
  hodnocení ty, které viděl víckrát.
- **Collections head to head:** až 8 kolekcí, které rozkoukal aspoň jeden, se dvěma pruhy postupu (cesty se
  nepočítají).
- **Movies:** záložky *Both · Only you · Only @kamarád* s mřížkou plakátů (48 + *Show all*).
- Migrace `20261107000000_compare.sql` – `public_profile` vrací **hodnocení jen příteli** (cizímu u veřejného profilu
  `ratings = null`). Výpočet v prohlížeči (`web/js/compare.js`), vykreslení `web/js/views/compare.js`.

#### Rozhodnutí ve fázi 36
- **Porovnat jde přítele i veřejný profil** – data veřejného profilu jsou stejně vidět; jen hodnocení zůstávají
  mezi přáteli (u veřejného profilu výzva „add as a friend to compare tastes too“).
- **Shoda = Jaccard**, ne „kolik z mých filmů viděl on“ – je souměrná, oběma vyjde stejné číslo.
- **Taste match až od 3 společně hodnocených filmů** – z jednoho nebo dvou by procento nic neznamenalo.

### Fáze 37 – požadavky na filmy ✅ (8. 11. 2026) – **V3.5.1**
- **Záložka Requests** v hlavičce (přihlášení; na užších noteboocích a telefonu jen ikona ⊕) → `#/requests`:
  - **New request:** hledání v TMDB přímo na stránce (Edge Function `requests`), u každého filmu stav –
    *In MMD* (už ho máme, odkaz do hledání), *Requested* (už ho chci), *+1 Wanted* (čeká cizí požadavek –
    výběr se počítá jako +1), *+ Add*. Až **20 filmů** v jednom požadavku (štítky s ×), nepovinná poznámka pro
    admina. Nejvýš **5 nevyřízených požadavků** (+1 jde dávat dál).
  - **My requests:** požadavky se stavem *Pending / Added / Rejected / Partly added*, u každého filmu zvlášť
    (u přidaného i kolekce, kam ho admin zařadil); nerozhodnutý požadavek jde zrušit.
  - **Wanted movies:** všechny požadované filmy bez jmen žadatelů – záložky Pending / Added / Rejected,
    filtr podle názvu, počet zájemců a **+1** (zpět jde vzít).
- **Hledání:** pod výsledky „Can't find a movie? **Request it**“ (předvyplní dotaz); filmy mimo kolekce se
  najdou s pilulkou *Other movie* a jdou zapsat jako viděné / do watchlistu.
- **Admin → Requests:** karta požadavku (nick, datum, poznámka), u každého filmu zaškrtnutí, počet zájemců a výběr
  kolekce – předvybraný **návrh podle TMDB** (stejná série = kolekce, kde už je jiný díl; produkční společnost =
  studio stejného jména), nebo *No collection*. **Approve / Reject** pro zaškrtnuté filmy (celý požadavek nebo
  výběr). Rozhodnutí platí pro film ve všech čekajících požadavcích. Po přijetí do kolekce ukáže **řádky do seedu**
  (s tlačítkem Copy) – jinak by film z kolekce smazal příští import.
- **Statistiky / profil:** panel **Other movies** (viděné filmy mimo kolekce).
- **Seed:** série **The Texas Chainsaw Massacre** (9 filmů; remake 2003/2006 volitelný) a **Wrong Turn**
  (7 filmů; reboot 2021 volitelný) – požadavek od kamaráda.
- Migrace `20261108100000_film_requests.sql` (tabulky `film_requests`, `film_request_items`, `film_request_votes`,
  funkce `wanted_films`, `film_request_pending`, pohled `other_films`), nová Edge Function `requests`,
  funkce `admin` rozšířená o `requests` a `request-decide`. Ověřeno na lokálním Postgresu (cizí požadavky
  nejsou vidět, přímý zápis požadavku neprojde, +1 jen u čekajícího filmu, zrušit jde jen nerozhodnutý požadavek).
- Hlavička: správce má v hlavičce o odkaz víc – do 1 439 px jsou Coming soon a Requests jen ikony
  (ostatním do 1 180 px), na 320 px menší okraje.

**Doplnění seedu (8. 11.):** série **RoboCop** (1987, 2, 3; remake 2014 volitelný), **Black Christmas** (1974 + dva
remaky volitelně), **Terrifier** (All Hallows' Eve volitelně), **Happy Death Day** (2 filmy) a **X Trilogy**
(X, Pearl, MaXXXine – s pořadím v příběhu: Pearl → X → MaXXXine). Návrhy od kamaráda a první požadavky:
RoboCop 2 a 3 admin přijal do 80s Action (návrh podle TMDB série) – patří ale do vlastní kolekce, takže řádky do
seedu v 80s Action nejsou a příští import 80s Action je odtamtud odebere.

#### Rozhodnutí ve fázi 37
- **Údaje o filmu bere z TMDB server**, ne web – v seznamu požadavků (vidí ho všichni) tak nemůže být podvržený název.
- **+1 místo duplicitního požadavku** – správce vidí, kolik lidí film chce, a nemá ve schránce desetkrát totéž.
- **Jedno rozhodnutí na film**, ne na požadavek – stejný film od tří lidí se přijme (nebo zamítne) jednou.
- **Návrh kolekce jen jako návrh** – produkční společnosti v TMDB jsou nepřesné (Disney je u spousty filmů),
  zařazení potvrzuje správce.

### Fáze 38 – požadavky na kolekce ✅ (8. 11. 2026) – **V3.5.2**
- **Requests → New request** má přepínač **Movies | Collection**:
  - *Movies* – beze změny (až 20 libovolných filmů).
  - *Collection* – u výsledku hledání **Choose series** načte sérii TMDB: karta s díly (všechny předem zaškrtnuté,
    filmy už v MMD označené *In MMD*), *Change series*. Film bez série → „request it as a movie“ (s přepnutím),
    série s kolekcí v MMD → odkaz na ni, série s čekajícím požadavkem → hláška. Film z jiné série →
    **„Nuh uh, buddy! 🙅 … A collection request can only contain movies from one series.“** Odeslat jde
    až od 2 dílů.
  - *My requests* u požadavku na kolekci ukáže **Collection: název série**.
- **Admin → Requests:**
  - **Suggested new collections** – aspoň 2 požadované filmy ze stejné série TMDB, která v MMD nemá kolekci
    (napříč všemi čekajícími požadavky): název k úpravě + **Create collection** (celá série).
  - **Collection request** – karta s díly (zaškrtnutí), název k úpravě, **Create collection** ze zaškrtnutých dílů
    (nezaškrtnuté se zamítnou) nebo **Reject**.
  - Nová kolekce: filmy z TMDB, pořadí vydání, kategorie podle nejčastějších žánrů (nejvýš 2), barva podle názvu,
    na konci přehledu; čekající požadavky na její filmy → *Added*.
- **Seed se doplňuje sám** (přání 8. 11. – „zautomatizovat, aby se to dostávalo do souborů“):
  - `universe_items.source` = `seed` / `request`. Film přidaný z požadavku (i celá nová kolekce) má `request` –
    **import ho nesmaže**, i když v seedu ještě není (řadí se za filmy ze seedu).
  - **`./scripts/sync-seed.sh`** pošle `universes.json` funkci `tmdb` (`action=seed-sync`), ta do něj **textově**
    dopíše chybějící filmy (řádek na konec `films` dané kolekce, s `tmdb` ID, skupinou, popiskem…) a celé nové
    kolekce (na konec seznamu). Zbytek souboru zůstane, jak je (i konce řádků CRLF z Windows); výsledek se
    ověří jako platný JSON. Stačí Git Bash a curl. Opakované spuštění nic nezdvojí.
  - **`./scripts/import.sh` spustí synchronizaci sám** před importem – importovaný film se pak stane obyčejnou
    položkou `seed`. Změněný seed se jen commitne.
  - Admin panel po přijetí ukáže uložené řádky už jen pro kontrolu (kopírovat není potřeba).
  - Migrace označí i filmy přijaté ve V3.5.1 – kromě **RoboCop 2 a 3 v 80s Action** (mají vlastní kolekci,
    příští import 80s Action je odebere, jak bylo v plánu).
- **Seed:** MaXXXine a oba remaky Black Christmas s pevným TMDB ID.
- Migrace `20261108110000_collection_requests.sql` (`film_requests.kind`, `tmdb_collection_id`,
  `collection_name`; `universe_items.source`), funkce `requests` (akce `series`, `create` s `kind: collection`),
  `admin` (`request-create-collection`, `new_collections` v `requests`), `tmdb` (`seed-sync`, import nemaže
  položky z požadavků). Ověřeno: lokální Postgres (omezení druhů, označení starých položek), unit test doplnění
  seedu (LF i CRLF, opakované spuštění, nová kolekce), testy webu (oba režimy, nuh uh, admin, 320 px).

#### Rozhodnutí ve fázi 38
- **Kolekce jen z jedné série TMDB** – oficiální kolekce má jasnou hranici (díly série), nemíchá se; libovolný
  výběr filmů je vlastní seznam (V3.5.3).
- **Kontrolu série dělá server** podle TMDB – web ji ukazuje jen pro pohodlí, podvrhnout ji nejde.
- **Seed zůstává zdrojem pravdy**, ale ruční kopírování odpadá: databáze si pamatuje, co přišlo z požadavků,
  a skript to do souboru dopíše sám. Úprava souboru jde přes funkci (ne Node na počítači), aby stačil Git Bash.
- **Úprava seedu je textová** (vložení řádků), ne přeformátování celého souboru – diff v gitu ukáže jen nové řádky.

### Fáze 38a – seed bez ruční práce ✅ (8. 11. 2026) – **V3.5.2.1**
Podnět: po přidání Lethal Weapon 5 do Warner Bros. bylo potřeba ručně upravit seed (řádek, pořadí, čárky).
- **Všechny úpravy z aplikace se propisují do seedu** (`sync-seed.sh`, spouští ho i `import.sh`):
  - film přidaný v admin panelu, upravený (skupina, série, popisek, volitelný, poznámka, pořadí v příběhu),
    přesunutý šipkami nebo odebraný,
  - úprava kolekce (název, popis, barva, typ, kategorie, obal), nová kolekce a smazaná kolekce,
  - filmy z požadavků a kolekce ze série (jako ve V3.5.2).
- Jak to funguje: změnu od přihlášeného správce pozná databáze sama (triggery) – položka dostane
  `source = 'admin'`, kolekce `source = 'app'`, odebrání se zapíše do `seed_removals`. Sync přepíše **jen bloky
  dotčených kolekcí**: pořadí filmů podle databáze, nezměněné řádky do písmene stejné (u upraveného se zachová
  pořadí klíčů), filmy ze seedu bez položky v databázi (neimportované, nenalezené) zůstanou na svém místě.
  Import pak vše převezme jako `seed` a záznamy o odebrání smaže.
- **Řazení podle data premiéry:** film přidaný z požadavku i v admin panelu se zařadí před první film, který
  vyšel později (bez data na konec, u cesty vždy na konec). Přidání v admin panelu jde nově přes funkci `admin`
  (akce `add-item`) – nastaví i příznak Coming soon u nevydaného filmu.
- **Kolekce ze série → i do studia:** u požadavku na kolekci a u návrhu nové kolekce *Also add to:* se studii
  z návrhů – předem zaškrtnuté je studio, kde už jiné díly série jsou (Lethal Weapon → Warner Bros.). Díly se
  přidají se sérií (franchise) podle už zařazených dílů a s oddílem podle desetiletí (1980s…), pokud ho studio
  používá.
- Migrace `20261108130000_seed_sync_app_edits.sql` (`universes.source`, `universe_items.source` + `admin`,
  tabulka `seed_removals`, triggery), funkce `admin` (`add-item`, řazení podle data, `also`), `tmdb` (nový
  `seed-sync`, import nastaví `source = 'seed'` a smaže záznamy o odebrání). Ověřeno: lokální Postgres
  (triggery jen pro přihlášeného, ne pro Edge Functions), unit testy syncu (beze změny = beze změny souboru,
  přidání doprostřed, úprava popisku, odebrání, hlavička a obal, smazaná kolekce uprostřed i na konci, nová
  kolekce, CRLF, opakované spuštění, film s jiným názvem v TMDB), řazení podle data a pole pro studio.

#### Rozhodnutí ve fázi 38a
- **Seed zůstává zdrojem pravdy, databáze si pamatuje jen rozdíly** – žádné přepisování celého souboru
  z databáze (ztratily by se ručně psané filmy, které se zatím nenašly, a diff by byl nečitelný).
- **Při konfliktu vyhrává admin panel** u filmů, které v něm byly upravené; ručně přidané řádky zůstanou.
- **Pořadí kolekcí na přehledu** se nepropisuje (přesouvání bloků v souboru by dělalo velké diffy) – kdo chce
  jiné pořadí natrvalo, přesune blok v seedu.

### Fáze 38b – quality of life ✅ (8. 11. 2026) – **V3.5.2.2**
Podnět: kolekcí je přes sto, přehled je dlouhý a v adminu se špatně hledá.
- **Hledání v admin panelu** – ve všech záložkách stejné pole (`views/admin-search.js`): filtruje okamžitě
  v prohlížeči, bez ohledu na velikost písmen a diakritiku, zvýrazní shodu, ukáže „12 of 107“, **/** skočí
  do pole, **Esc** ho vymaže; hledaný text a filtr se pamatují po dobu návštěvy (po návratu z detailu kolekce).
  - *Collections*: název, adresa, kategorie **i film v kolekci** (🎬 název filmu u řádku); přepínače
    Series / Studios / Genre picks / Paths; při hledání se schovají šipky pořadí.
  - *Users*: přezdívka a e-mail; Admins / Google / Email (/ ⚠ Flagged, když nějaký je).
  - *Nicknames*: slovo; Contains / Exact.
  - *Requests*: žadatel, poznámka, série, filmy; Movies / Collections (i návrhy nových kolekcí).
- **Přehled kolekcí:**
  - Řazení **A–Z** (výchozí; úvodní člen „The / A / An“ se přeskakuje – *The Purge* je u P), *Recently added*,
    *My progress* (přihlášený): nahoře **rozkoukané** (od nejvíc zhlédnutých), pak **nenačaté**, **dokoukané**
    až na konci (obojí podle abecedy) – dokoukané kolekce člověk hledá nejmíň. Volba se pamatuje.
  - V přehledu všech druhů ukáže každá skupina (Series, Studios…) jen **dvě řady** (na úzkém displeji
    3 řady) a tlačítko **Show all N** / *Show fewer*. Počet karet podle skutečného počtu sloupců –
    přepočítá se při změně šířky okna. Vybraný jeden druh (záložka Series…) = vše bez sbalení.
- Jen web – žádná migrace ani Edge Function. Ověřeno testy webu (pořadí, sbalení na 1280 / 900 / 390 /
  320 px, rozbalení, řazení, hledání ve všech záložkách, zapamatování filtru, diakritika, /).

#### Rozhodnutí ve fázi 38b
- **Hledání v prohlížeči, ne v databázi** – admin seznamy jsou celé načtené (stovky řádků), filtr je okamžitý.
- **Pořadí kolekcí z admin panelu (šipky)** dál určuje pořadí v seedu a v adminu; přehled pro uživatele se
  řadí podle abecedy.
- **Sbalení podle řad, ne pevný počet** – „dvě řady“ vypadají stejně na každé šířce (pevných 14 by na mobilu
  znamenalo 7 řad, na širokém monitoru půl řady).

### Fáze 38c – hlídání nových dílů ✅ (8. 11. 2026) – **V3.5.2.3**
- **Které série se hlídají:** u každé kolekce typu *series* série TMDB, ze které vznikla
  (`universes.tmdb_collection_id`, kolekce ze série od V3.5.2.3), a každá série TMDB, ze které má kolekce
  **aspoň 2 filmy** (Lethal Weapon, Alien, Avengers v MCU…). Studia, žánrové výběry a cesty se nehlídají.
- **Kdy:** sama, když správce otevře admin panel (záložka Collections) a od poslední kontroly uběhlo
  20 hodin; tlačítkem **Check now** kdykoli. Žádný plánovač ani další nastavení.
- **Co udělá:**
  - díl série, který v kolekci chybí → panel **New movies in your series** nahoře v admin panelu:
    *Add* (zařadí se podle data premiéry, zaškrtnutá studia s jinými díly série – např. Warner Bros. –
    dostanou film taky) nebo *Dismiss* (už se nenabídne); *Dismiss all* po první kontrole, která najde
    i dávno vynechané filmy; zrušené filmy (*Canceled*) se nenabízejí,
  - u filmů, které v kolekcích jsou, srovná **datum premiéry** podle TMDB (posunutá premiéra → Coming soon
    sedí samo),
  - filmům bez zjištěné série je doplní z TMDB (po 150 za kontrolu; import je doplní všem najednou).
- Přidané filmy se do seedu propíšou samy (sync, V3.5.2.1).
- **Popisy kolekcí ze série** se zkracují na celé věty (tečka mimo závorky, ne „Mr.“ / iniciály); když se
  nevejde ani první věta, useknutí na slově s „…“ (oprava „…in German, in“ u Winnetou).
- Migrace `20261108140000_series_watch.sql` (`films.tmdb_collection_id`, `universes.tmdb_collection_id`,
  tabulky `series_updates` a `admin_state`), funkce `admin` (akce `series-updates`, `series-check`,
  `series-decide`, `series-dismiss-all`), `tmdb` (import ukládá sérii filmu). Ověřeno: unit test kontroly
  (doplnění sérií, hlídané série, nové díly, zrušený film přeskočen, posunuté datum, druhá kontrola beze
  změn, přidání i do studia, zahození), zkracování popisů, testy webu (panel, Add / Dismiss, Check now,
  Dismiss all, 360 px).

#### Rozhodnutí ve fázi 38c
- **Kontrola při otevření admin panelu, ne plánovač** – nic dalšího se nenastavuje (žádný cron, žádné
  tajemství na GitHubu); denní kontrola stačí, nové díly se oznamují měsíce dopředu.
- **Jen kolekce typu série** – studia a žánrové výběry jsou kurátorské; díly do studia se nabízejí jen
  u filmu, který se přidává do série.
- **Data premiér se srovnávají bez ptaní** – TMDB je pro data zdroj pravdy; seed obsahuje jen rok.

### Fáze 39 – vlastní seznamy ✅ (9. 11. 2026) – **V3.5.3**
- **Tlačítko ☰ „Add to list“** u každého filmu v kolekci, v hledání a v seznamu → okno se seznamy
  (zaškrtnutí film hned přidá / odebere), dole rovnou **nový seznam** s tímhle filmem; odkaz *Manage my lists*.
- **Profil → záložka Lists** (`#/lists`, vedle Achievements / Stats / Friends): založení seznamu (název,
  viditelnost) a karty mých seznamů – obálka ze 4 plakátů, počet filmů, viditelnost, zobrazení.
- **Stránka seznamu** (`#/list/<id>`) používá stránku kolekce: počítadlo, watchlist, hodnocení, Up next
  a **postup toho, kdo seznam otevřel**; chystané filmy v Coming soon. V banneru autor (odkaz na profil),
  viditelnost 🔒 / 👥 / 🌍 a 👁 zobrazení.
  - **Autor:** *Edit list* (název, popis, viditelnost, 1–3 kategorie, smazání), šipky ↑ ↓ a *Remove*
    u filmu, × u chystaného filmu; poznámka k filmu se ukazuje (zatím bez úprav v aplikaci).
- **Veřejný profil → záložka Lists**: seznamy, které smí návštěvník vidět (veřejné; u přítele i „friends“);
  u soukromého profilu jen veřejné seznamy, a jen když nějaké jsou.
- **Počítadlo zobrazení:** přihlášený jednou navždy, nepřihlášený jednou za den (náhodné ID prohlížeče);
  autor se nepočítá; počítadlo mění jen databázová funkce (`register_list_view`), autor ho nastavit nemůže.
- **Zakázaná slova** v názvu a popisu (seznam z admin panelu, po slovech: *exact* = celé slovo, *contains* =
  slovo obsahuje zakázané; zakázaná slova kratší než 4 znaky jen jako celé slovo – „ass“ nezablokuje
  „Assassin“). **Limity:** 50 seznamů, 300 filmů, 3 kategorie.
- **Úzký telefon (≤ 480 px):** tlačítka filmu (☰ ☆ − 0 +) se přesunula pod název – přibylo ☰ a název
  by se jinak lámal po písmenech.
- Migrace `20261109100000_lists.sql` (tabulky `lists`, `list_items`, `list_categories`, `list_views`, funkce
  `can_view_list`, `list_info`, `user_lists`, `my_lists_for_film`, `register_list_view`, `is_text_allowed`,
  kontroly v triggerech). Jen web + migrace, žádná Edge Function. Ověřeno: lokální Postgres (viditelnost
  soukromá / veřejná / nepřihlášený, cizí zápis zakázán, zakázané slovo, limit kategorií, počítadlo nejde
  nastavit, zobrazení autora / opakované / nepřihlášený za den), testy webu (☰ v kolekci a hledání, nový
  seznam, Moje seznamy, detail, přesun, odebrání, úpravy, cizí seznam, veřejný profil, smazání, 320 px).

#### Rozhodnutí ve fázi 39
- **Stránka seznamu = stránka kolekce** (stejná třída) – seznam umí všechno, co kolekce (počítadlo,
  hodnocení, Up next), a každá další úprava kolekcí se projeví i v seznamech.
- **Odkaz na seznam podle čísla** (`#/list/12`), ne podle názvu – název jde měnit a dva lidé můžou mít
  stejný.
- **Veřejný seznam = kdokoli s odkazem**; v hledání a v Community se objeví až ve V3.5.4.

### Fáze 40 – komunita ✅ (9. 11. 2026) – **V3.5.4**
- **Komunitní seznam** = veřejný, neskrytý, **aspoň 3 filmy** (prázdné a rozpracované seznamy se nevystavují).
- **Přehled:** úplně dole pod Paths sekce **Community** – **jedna řada 7** nejzobrazovanějších (na šířku
  obsahu, na telefonu se posouvá do strany), autor a 👁 u karty, tlačítko *All N community lists →*.
  Řídí se žánrem; nová záložka **Community** mezi druhy kolekcí ukáže všechny (podle zobrazení – řazení
  A–Z se u ní schová, počty u žánrů počítají seznamy). Záložka se pamatuje jako ostatní.
- **Hledání:** oddíl **Lists** – veřejné seznamy podle názvu, popisu nebo autora (všechna slova dotazu).
- **Nahlášení:** u cizího seznamu (přihlášený) **⚑ Report** → důvod (urážlivé, spam, spoilery, jiné)
  + poznámka; jedno nahlášení na uživatele a seznam, autor neví, kdo nahlásil.
- **Admin → záložka Reports:** nahlášené seznamy (důvody s počtem, poznámky) → *Hide list* / *Dismiss
  reports*; skryté seznamy níž → *Show again*. Skrytý seznam vidí jen autor (s upozorněním na stránce
  seznamu a štítkem na kartě) a správce; zmizí z komunity, hledání i profilu. Autor ho sám odkrýt nemůže.
- Migrace `20261109110000_community.sql` (`lists.hidden`, `list_reports`, `can_view_list_row`,
  `community_lists`, `admin_reported_lists`, `admin_moderate_list`; `list_info` a `user_lists` znají skrytí
  a nahlášení). Jen web + migrace. Ověřeno: lokální Postgres (komunita, vlastní seznam nahlásit nejde,
  skrytí zmizí z komunity i pro nepřihlášeného, autor vidí a neodkryje, správcovské funkce jen pro správce),
  testy webu (řada a záložka Community, filtr žánru, hledání, nahlášení, skrytý seznam, admin Reports,
  320 px).

#### Rozhodnutí ve fázi 40
- **Na přehledu jen jedna řada** – hlavní obsah jsou kurátorské kolekce, komunita je doplněk.
- **Pořadí podle zobrazení** (ne podle hodnocení) – zobrazení se počítají poctivě (jednou na uživatele).
- **Skrytí místo smazání** – správce nemaže cizí práci; autor seznam po úpravě může požádat o odkrytí.

### Fáze 41 – přepracování postupu ✅ (9. 11. 2026) – **V3.6.1**
- **Strmější křivka úrovní:** XP na úroveň = 150 · (úroveň − 1)^1,85 (zaokrouhleno na 50) – úroveň 2 = 150,
  5 = 1 950, 10 = 8 750, 15 = 19 800, 20 = 34 800, 25 (*Legend*) = 53 650. Simulace: 100 filmů ≈ úroveň 5,
  500 ≈ 10–11, *Legend* ≈ 3 000+ filmů.
- **XP za kolekci podle velikosti:** 10 XP za každý povinný film dokončené kolekce (dřív pevných 100 – malá
  dvoudílná kolekce dávala stejně jako MCU).
- **XP za úrovně achievementů:** 25 / 50 / 100 / 200 / 400 / 800 (Bronze … Legend).
- **Vyšší úrovně achievementů:** Collector 10 / 50 / 100 / 200 / **500 / 1 000**, Screen Time 24 / 100 / 200 /
  **500 / 1 000 h**, Completionist 1 / 5 / 10 / 20 / **50**, Rewatcher 3 / **5 / 10**; Marathon beze změny.
- **„Seen before“** – zhlédnutí bez data (`watches.seen_before`, `watched_on` = den zápisu):
  - u neviděného filmu odkaz **Seen it before?** (kolekce, seznam, hledání); stav **Seen before**,
    případně „Watched 2× · Seen before“,
  - pod postupem kolekce / seznamu **Seen these before? Mark the N you haven't logged as seen** – hromadně
    (s potvrzením) – rychlé doplnění pro nováčky se stovkami viděných filmů,
  - počítá se do viděných filmů, opakování, postupu kolekcí, Up next, Collectoru, Completionistu, fanoušků;
    **ne** do Screen Time, Marathonu, času, grafů po měsících a rocích, sérií dní, nejlepšího dne
    (a ve V4.5 ani do Wrapped),
  - `my_film_counts.last_watched_on` jen z datovaných zhlédnutí; veřejný profil a porovnání příznak znají.
- XP i úrovně se počítají ze zhlédnutí, takže nová pravidla platí **zpětně** – po aktualizaci úrovně klesnou.
- Migrace `20261109120000_seen_before.sql`. Jen web + migrace. Ověřeno: lokální Postgres, simulace úrovní
  (10–1 240 filmů, 300 filmů jen „Seen before“), testy webu (Seen it before?, hromadně, stav, profil,
  statistiky, porovnání, seznamy).

- **V3.6.1.1 (9. 11.) – Legend ještě dál:** 3 000 filmů na Legend bylo málo (přání: zhruba o 30 000 XP víc).
  Nová křivka **110 · (úroveň − 1)^2,07**: 2 → 100, 3 → 450, 5 → 1 950 (beze změny), 10 → 10 400,
  15 → 25 950, 20 → 48 800, **25 (Legend) → 79 150 XP**. Simulace: 100 filmů ≈ úroveň 5, 500 ≈ 9–10,
  1 000 ≈ 13, 3 000 ≈ 20, **Legend ≈ 4 500–5 000 filmů**. Začátek je o chlup snazší, konec o hodně těžší.

#### Rozhodnutí ve fázi 41
- **„Seen before“ jako příznak, ne prázdné datum** – všechno, co pracuje s datem (pohledy, řazení), dál
  funguje; časové statistiky ho prostě přeskočí.
- **Hromadné doplnění jen pro nezalogované filmy** – nic se nezdvojí a nic se nesmaže.
- **Doplněné filmy nedávají Marathon ani čas** – jinak by jeden večer doplňování odemkl úrovně, na které
  se má dlouho koukat.

### Fáze 42 – optimalizace a úklid ✅ (9. 11. 2026) – **V3.6.2**
Uzavírá kapitolu 3 – bez nových funkcí, kód a databáze v nejlepším stavu před V4.0.
- **Sdílené moduly místo kopií:**
  - `js/db.js` – `check()`, `fetchAllRows()` (stránkování po 1 000 řádcích) a `callFunction()` pro volání
    Edge Functions (dřív vlastní kopie v `data.js`, `social.js`, `ratings.js`, `achievements.js`, `admin.js`,
    `requests.js`),
  - `views/modal.js` – jedno okno pro *Add to list*, úpravu seznamu a nahlášení (Esc, klik vedle, ×,
    vrácení fokusu, zavření při změně adresy),
  - `views/list-button.js` – tlačítko ☰ (okno se načte až po kliknutí),
  - `views/film-controls.js` – hvězdička watchlistu (dřív 5 kopií) a barevná pilulka kolekce (dřív 5 kopií).
- **Úklid:** nepoužívané funkce (`isUnreleased`, `addFilmFromTmdb`, `RequestError`) a texty, nepoužité
  importy (kontrola `tsc --noUnusedLocals`), zdvojená pravidla v `style.css`; service worker a
  `modulepreload` v `index.html` znají všechny moduly (některé novější chyběly – offline by se nenačetly).
- **Databáze** (migrace `20261109130000_optimize.sql`):
  - pravidla RLS volají `auth.uid()` a `is_admin()` přes `(select …)` – Postgres je spočítá jednou za dotaz,
    ne pro každý řádek (doporučení Supabase *auth_rls_initplan*); přepíše se automaticky každé pravidlo,
    význam se nemění, migrace jde spustit opakovaně,
  - indexy pro cizí klíče (`universe_items.tmdb_id`, `watches.tmdb_id`, `watchlist.tmdb_id`,
    `universes.cover_tmdb_id`, `film_request_items.universe_id`, `film_request_votes.user_id`,
    `list_categories.category_id`, `list_reports.reporter_id`),
  - smazaný sloupec `universes.owner_id` (vlastní univerza z V1 nahradily vlastní seznamy) a s ním
    pravidlo „Official and own universes are readable“ → jednoduché „Universes are readable“.
- **Přístupnost:** kontrola axe (WCAG 2 A/AA) všech hlavních stránek ve světlém i tmavém režimu – opraveno:
  - kontrast bílého textu na tlačítkách: světlá mosaz `#a8792b` → `#8f6522` (3,9 → 5,2 : 1),
  - tlačítka v barvě kolekce: nová proměnná `--u-fill` – barvu, u které by text nebyl čitelný ani bílý, ani
    černý (např. červená MCU `#e23636`, 4,4 : 1), mírně ztmaví (`fillFor()` v `theme.js`); `inkFor()` volí
    vždy čitelnější z obou barev textu,
  - popisek u ukazatelů postupu na kartách kolekcí a u loga v hlavičce (na mobilu jen 🎬).
- **Lighthouse** (mobil, lokální server s gzip): výkon 92, přístupnost 100, osvědčené postupy 96 (chyby jen
  z blokované sítě v testu), SEO 100. Zbylé rady (minifikace, cache) řeší nasazení / GitHub Pages.
- **Testy v repozitáři** (`tests/`, Node.js 20+ bez instalace balíčků, spuštění `node --test`): úrovně a XP,
  achievementy (včetně *Seen before*), hledání a kontrast barev všech kolekcí ze seedu.
  Spouští se i při každém nasazení (GitHub Actions) – když test selže, web se nenasadí a zůstane předchozí verze.
- Ověřeno: lokální Postgres (migrace 2×, chování RLS), testy webu (seznamy, komunita, QoL, série, požadavky,
  Seen before, hledání, statistiky, porovnání, hodnocení, přátelé…) proti V3.6.1.1 beze změny výsledků.

- **V3.6.3 (9. 11.) – plán kapitoly 4:** poslední vydání před V4.0, jen dokumentace – nové pořadí
  V4.3 *Velké doplnění filmů* (pět částí V4.3.1–V4.3.5, cíl 2 000 filmů), V4.4 *Wrapped*, V4.5 *Optimalizace
  před seriály*; čísla fází kapitoly 4 posunutá o jednu (V4.0 = fáze 43).

- **V3.6.4 (12. 11.) – rychlejší přehled pro přihlášené:** Lighthouse na ostrém webu po přihlášení ukazoval
  výkon 48–69 (host 92). Měřeno lokálně s realistickými daty (116 kolekcí, ~1 300 filmů, ~1 000 zhlédnutí,
  zpoždění sítě): **V3.6.2 ani V3.6.3 nic nezhoršily** (stejné skóre jako V3.6.1.1) – pomalý byl přehled
  přihlášeného od začátku, jen se dřív neměřil. Rozdíly mezi běhy v prohlížeči dělají hlavně rozšíření
  a zátěž počítače (měřit v anonymním okně). Opraveno:
  - **karty kolekcí se tvoří, až jsou vidět** – ve sbaleném přehledu jen první řady (na mobilu 24 místo 116),
    zbytek po *Show all*,
  - **dorazivší seznamy komunity překreslí jen řadu Community** (dřív se kvůli nim stavěla celá mřížka znovu),
  - **osobní data a katalog se stahují hned při startu**, souběžně s ověřením přihlášení (dřív až po načtení
    profilu a vykreslení přehledu) – „Co dneska?“ je o jedno kolo odpovědí dřív,
  - **achievementy berou kolekce a položky z mezipaměti přehledu** (dřív dva velké dotazy navíc),
  - **velký katalog se stahuje po třech stránkách najednou** (`fetchAllRows(…, { parallel: 3 })`) –
    připraveno na V4.3, kdy položek bude přes 2 000,
  - plakáty „Co dneska?“ se načítají hned, karty kolekcí přihlášeného líně,
  - hlavička při startu neukáže přihlášenému na okamžik *Sign in / Register*.
  - Výsledek (Lighthouse mobil, lokálně, 4 běhy): výkon **71–76 → 82–84**, TBT **400–530 → 140–200 ms**.
    LCP (~4 s v simulaci pomalé sítě) teď určuje hlavně síť – řetěz HTML → JS → data → plakát; další krok
    (mezipaměť katalogu v prohlížeči pro opakované návštěvy) patří do **V4.6** (plán od 14. 11.).

#### Rozhodnutí ve fázi 42
- **Testy prohlížeče (Playwright) zůstávají mimo repozitář** – stojí na podvržených odpovědích Supabase,
  které se s každou verzí mění; do repozitáře jdou rychlé testy čisté logiky, které jdou spustit kdekoli.
- **Žádný build krok navíc** – minifikace už běží při nasazení (V2.7), sdílené moduly stačí.
- **Barva kolekce se kvůli kontrastu jen ztmaví a jen na tlačítkách** – záře, okraje a texty zůstávají
  v původní barvě, vzhled se skoro nezmění.

### Fáze 43 – nastavení ✅ (14. 11. 2026) – **V4.0**
První verze kapitoly 4 (přizpůsobení). Bez migrace a bez změny Edge Functions – nastavení vzhledu se ukládá
v prohlížeči (`localStorage`, klíč `mmd-settings`).
- **Tlačítko ⚙ v hlavičce** (místo ☾ / ☀) otevře okno *Appearance* – změny platí hned, bez obnovení stránky;
  odkaz *All settings →* vede na novou stránku **Settings** (`#/settings`, i pro nepřihlášené).
- **Volby vzhledu** (`js/settings.js`, ovládání `views/appearance.js` – stejné v okně i na stránce):
  - **Mode:** System (podle systému, mění se s ním) / Light / Dark,
  - **Style:** Modern (dosavadní) / **Paper classic** – papírový deník: teplý papír, linky jako v sešitě,
    patkové písmo (systémové – Charter / Cambria / Georgia, nic se nestahuje), bez barevných září, menší
    zaoblení; ve světlém i tmavém režimu,
  - **Color:** Collection colors (dosavadní – stránka kolekce v barvě kolekce) nebo pevná barva **Brass, Pink,
    Blue, Green, Purple** – pak má celá aplikace jednu barvu (karty kolekcí v přehledu si svou barvu nechávají
    jako poznávací znak); každá barva má odstín pro tmavý a světlý režim s kontrastem textu ≥ 5,8 : 1,
  - **Density:** Comfortable / **Compact** (menší karty kolekcí – víc na řádek, nižší řádky filmů),
  - **Animations:** System / **Reduced** (vypne přechody a animace i bez nastavení systému).
- **Defaults** na stránce Settings: výchozí pořadí filmů v kolekci (Release / Story / By series) a řazení
  přehledu (A–Z / Recently added / My progress) – stejné volby, jaké si stránky už pamatovaly (`prefs.js`).
- **Profil × Nastavení:** profil = achievementy + záložky Stats, Friends, Lists a nově **⚙** (Settings);
  nastavení = **účet** – nick, veřejný profil, heslo, instalace aplikace, **Sign out** a smazání účtu.
  Tlačítko *Sign out* zmizelo z hlavičky (víc místa na telefonu). Nový uživatel z Googlu se při volbě
  nicku dostane rovnou do Settings.
- **Bez probliknutí:** skript v `<head>` použije uložené nastavení ještě před vykreslením; volba ze starého
  přepínače (`mmd-theme`) se převezme. Barva lišty prohlížeče (`theme-color`) odpovídá zvolenému pozadí.
- **Přístupnost:** volby jsou skupiny přepínačů (radio) s popisky; kontrola axe všech kombinací (2 styly ×
  2 režimy × barvy) – opraveno i dřívější: tlačítko „Mark as watched“ v „Co dneska?“ v barvě kolekce
  (ztmavení jako u ostatních tlačítek), počty na žetonech žánrů ve světlém režimu, seznam „Almost there“.
- Test `tests/settings.test.mjs`; webové testy (seznamy, komunita, požadavky, heslo, CAPTCHA, moderace,
  přátelé, statistiky…) projdou; 320 px bez vodorovného posouvání (pět záložek profilu se vejde).

- **V4.0.1 (14. 11.) – rozložení Settings:** účet na širší obrazovce (od 900 px – počítač, tablet na šířku)
  ve **dvou sloupcích** – vlevo nick a heslo, vpravo veřejný profil, instalace, odhlášení a smazání účtu;
  karty se roztáhnou na šířku sloupce místo úzkého pruhu uprostřed. Stránka je zhruba o třetinu kratší,
  na telefonu zůstává vše pod sebou.

#### Rozhodnutí ve fázi 43
- **Nastavení jen v prohlížeči** – každé zařízení může vypadat jinak (telefon tmavý, počítač světlý); uložení
  k účtu je v nápadech na později.
- **Pevná barva nepřebarví karty v přehledu** – barva kolekce na kartě slouží k rozpoznání (MCU červená,
  Star Wars žlutá); mění se akcent aplikace a stránka kolekce.
- **Paper classic bez nového písma** – systémová patková písma, žádné stahování navíc (výkon z V3.6.4).
- **Sign out jen v Settings** – v hlavičce se na telefonu tlačil, odhlašuje se zřídka.

### Fáze 44a – mobil: základ, přehled a kolekce ✅ (15. 11. 2026) – **V4.1.1**
Telefon (do **599 px**) dostal vlastní, menší vzhled – zhruba 60–75 % dosavadní velikosti, podobně jako
aplikace typu Netflix. Počítač a tablet se nemění. Všechna pravidla pro telefon jsou na **konci `style.css`**
v jednom bloku (přebíjí starší úpravy pro úzké obrazovky).
- **Základ:** písmo 16 → 14 px (`html { font-size: 87.5% }` – zmenší se vše v `rem`), užší okraje (gutter
  12 px), menší zaoblení, tlačítka, pilulky, žetony, přepínače a nadpisy.
- **Spodní lišta** (`.tabbar`, vykresluje `renderTabbar()` v `app.js`): **Collections · Search · Soon ·
  Watchlist · Profile** (host: Collections · Search · Soon · Sign in); ikony podle Feather Icons (MIT);
  u Profilu úroveň, při žádosti o přátelství červené číslo. Hlavička na telefonu je nižší (48 px) a zůstal
  v ní jen název, ⚙, požadavky a Admin (host: Register).
- **„Co dneska?“** – tři řádky jen s popiskem, názvem a důvodem, bez plakátu a pilulek; tlačítka vpravo
  s krátkým popiskem **„+ Watched“** (čtečka obrazovky čte celé „Mark as watched“ – `data-short`).
- **Přehled:** karty kolekcí **3 na řádek** (min. 88 px; JS `gridColumns` počítá stejně), sbalené skupiny
  ukazují 3 řady; menší nadpis, hledání, záložky druhů a žetony žánrů.
- **Kolekce:** nižší úvod (bez minimální výšky, menší název a popis), **Up next v jednom pásu** (plakát,
  název, „+ Watched“), pořadí a „Unwatched only“ v jedné řadě.
- **Řádek filmu** v jednom řádku: plakát 40 px · název (2 řádky) s malými pilulkami a stavem · ☰ ☆ − 1 +
  (tlačítka 30 px) – **~75 px místo 136 px**; stránka MCU je zhruba o 40 % kratší.
- **Hustota Compact na telefonu není** – volba se tam nezobrazuje a pravidla platí až od 600 px.
- **Opraveno při kontrole:** hlavička přetékala na šířce 600–819 px (tablet na výšku) – popisky odkazů se
  schovají do 860 px, název aplikace do 700 px; pole hledání přetékalo na 320 px.
- Ověřeno: 320 / 390 / 599 / 600 px bez vodorovného posouvání (přihlášený i host), kontrola přístupnosti
  (tmavý, světlý, Paper), webové testy upravené na spodní lištu.

#### Rozhodnutí ve fázi 44a
- **Mobil ve dvou částech místo pěti** (přání 15. 11.) – jde hlavně o rozměry, ne o přepisování logiky.
- **„Co dneska?“ bez plakátu** – na telefonu stačí název; plakát a pilulky zůstávají na počítači.
- **Hranice telefonu 599 px** – tablet na výšku (600+) má dosavadní rozložení i hustotu Compact.
- **Plochy pro klepnutí ~30 px u tlačítek v řádku filmu** – menší než 40 px, ale řádek je jinak nepoužitelně
  vysoký; hlavní akce („+ Watched“, spodní lišta) mají přes 40 px.

### Fáze 44b – mobil: profil, ostatní stránky a nové nastavení ✅ (17. 11. 2026) – **V4.1.2**
Druhá polovina mobilu – kapitola V4.1 je hotová.
- **Sbalitelné sekce** (`views/collapsible.js` – `<details>`, stav v prohlížeči `mmd-fold-…`, platí na všech
  šířkách): achievementy ve skupinách **Achievements**, **Category fans** (nově zvlášť) a **Completed
  collections**, každý panel statistik (Activity, Most watched, By decade…). Šipka ▾ / ▴ u nadpisu.
- **Nastavení na telefonu jako menu** (`phoneMenu()` v `views/settings.js`): řádky Appearance (s krátkým
  popisem „System · Modern“), Defaults, a pod nadpisem Account: Nickname (@nick), Public profile
  (Public / Private), Change password, Install the app, Sign out, Delete account (červeně). Klepnutím se
  řádek rozbalí, stránka se vždy otevře sbalená. Odkaz z veřejného profilu (`#/settings?open=public`)
  otevře rovnou svou položku. Po otočení telefonu / změně šířky se stránka přestaví (telefon ↔ dva sloupce).
- **Profil:** menší karta úrovně, **achievementy ve dvou sloupcích** (ikona 30 px, menší texty, úrovně se
  smrsknou do šířky karty).
- **Statistiky:** **tři dlaždice na řádek**, menší panely.
- **Watchlist:** plakát · název · tlačítka vpravo – **„+ Watched“** a **„✕“** (čtečka čte celé texty).
- **Coming soon, seznamy, požadavky, admin:** menší karty, řádky a tlačítka.
- **Okna** (Add to list, hodnocení, nahlášení…) se na telefonu otevírají **zespodu** (bottom sheet).
- **Kontrast:** popisky spodní lišty (dřív šedé na průsvitné liště, ve světlém režimu 4,2 : 1) a datum na
  odznacích dokončených kolekcí; aktivní položka lišty má akcent jen na ikoně a proužku.
- Ověřeno: 320 / 390 / 599 px na 16 obrazovkách bez vodorovného posouvání, přístupnost (tmavý / světlý,
  telefon / počítač), webové testy (nastavení v testech se rozbalí).

#### Rozhodnutí ve fázi 44b
- **Sbalování platí i na počítači** – kdo nechce Category fans nebo dlouhé panely, sbalí si je jednou.
- **Menu nastavení si stav nepamatuje** – otevře se vždy přehledně sbalené; pamatují si ho jen achievementy
  a statistiky, kam se člověk vrací.
- **Okna zespodu jen na telefonu** – na počítači zůstávají uprostřed.

### Fáze 44c – komunita: poctivá zobrazení, trend a sledování seznamů ✅ (17. 11. 2026) – **V4.1.3**
Podnět: u komunitních seznamů se nezdálo, že by počet zobrazení rostl. Rostl – jen se **nepočítá autor**
(testovací seznamy jsou pod účtem správce) a přihlášený se počítá **jednou za celou dobu**; startovní čísla
testovacích seznamů byla vymyšlená.
- **Zobrazení od nuly** (migrace `20261117100000_list_follows.sql`, jen při prvním spuštění) – čísla jsou
  teď opravdová. Pravidla počítání zůstávají: autor nikdy, přihlášený jednou navždy, nepřihlášený jednou
  za den. Nově se ale u každé návštěvy ukládá **den** (i u přihlášených).
- **Komunita podle trendu:** pořadí = **různí lidé za posledních 30 dní + 3 × sledující**, pak celkový počet
  zobrazení. Seznam, na který měsíc nikdo nepřijde, klesá; čím víc lidí, tím výš. Celkové číslo 👁 zůstává.
- **☆ Follow** na cizím seznamu (přihlášený, ne vlastní) → **★ Following**; u seznamu pilulka s počtem
  sledujících (☆ 3 followers), na kartách „☆ 3“. Limit 200 sledovaných seznamů.
- **Profil → Lists → Following** – sledované seznamy pod mými; změněné od poslední návštěvy nahoře se
  štítkem **UPDATED** (zmizí po otevření). Změnou je i odebraný film (nový trigger).
- Ověřeno: lokální Postgres (autor se nepočítá, přihlášený jednou, nepřihlášený jednou za den, vlastní /
  soukromý seznam sledovat nejde, Updated po změně a zmizení po návštěvě, trend, opakované spuštění
  migrace nesmaže počty), webový test sledování na počítači i telefonu.

#### Rozhodnutí ve fázi 44c
- **Sledují se seznamy, ne lidé** – sledování lidí by z aplikace dělalo sociální síť (zdi, sledující,
  moderování, soukromí); na lidi jsou přátelé, na oblíbené seznamy záložka Follow.
- **Trend za 30 dní, ne celkový počet** – starý seznam s mnoha zobrazeními by jinak navždy blokoval nové.
- **Sledující má váhu 3 návštěv** – sledování je silnější signál než jedno otevření.
- **Před jazyky (V4.2)** – nové texty se pak přeloží rovnou se vším ostatním.

### Fáze 45a – jazyky: rozhraní ✅ (17. 11. 2026) – **V4.2.1**
- **Pět jazyků:** English, Čeština, Deutsch, Español, Українська. Slovníky v `web/js/i18n/<jazyk>.js`
  (`en.js` je vzor a záloha – chybějící klíč se ukáže anglicky). `texts.js` vybere jazyk a před startem
  aplikace načte jeho slovník (jeden soubor navíc, jen pro neanglický jazyk).
- **Volba jazyka:** Settings → Appearance → Language (i v okně ⚙). Výchozí *Automatic* = podle jazyka
  prohlížeče (slovenština → čeština), jinak angličtina. Změna znovu načte aplikaci.
- **Data a čísla podle jazyka** (`LOCALE`: en-GB, cs-CZ, de-DE, es-ES, uk-UA) – kalendář, statistiky, řazení
  kolekcí A–Z. **Tvary podle počtu** přes `Intl.PluralRules` (1 film / 2 filmy / 5 filmů; ukrajinština
  one / few / many).
- **Tituly úrovní přeložené** (Komparzista → Legenda; DE Komparse, ES Extra, UK Масовка…).
- **Cyrilice:** přidané písmo `inter-cyrillic-wght-normal.woff2` (stáhne se jen u ukrajinštiny); nadpisy
  (Chakra Petch cyrilici nemá) se v ukrajinštině ukážou písmem Inter.
- **Nasazení:** minifikace s `--charset=utf8` (`deploy-pages.yml`) – cyrilice zůstane jako znaky, ukrajinský
  slovník má po zmenšení ~44 kB místo ~99 kB.
- **Měsíc v patičce v jazyce aplikace** (`APP_UPDATED = "2026-11"` → „listopad 2026“), desetinná čísla
  ve statistikách a hodnoceních s čárkou tam, kde se píše (57,7 dne; ★ 4,5), desetiletí „léta 1990“ / „1990er“.
- Ověřeno: kontrola slovníků (žádný chybějící klíč ani rozdílné zástupné znaky `{0}`), testy logiky
  (`node --test`), všechny obrazovky v každém jazyce na 320 / 390 / 700 / 1280 px bez přetečení.

#### Rozhodnutí ve fázi 45a
- **Admin panel zůstává anglicky** – používá ho jen správce; ušetří ~140 textů na jazyk.
- **Právní stránky (Terms, Privacy) zůstávají anglicky** – závazná je jedna verze; překlad by se musel
  udržovat se vším ostatním.
- **Změna jazyka = znovu načtení** – texty si moduly berou při startu; přepínání za běhu by znamenalo
  překreslit úplně všechno, a jazyk se mění jednou za čas.
- **Názvy filmů a kolekcí zatím anglicky** – přijdou ve V4.2.2 z TMDB (import je uloží do databáze).
- **Rozdělení V4.2 na dvě části** – texty rozhraní jsou jen web, přeložená data potřebují migraci,
  Edge Function a nový import; menší kroky se lépe zkoušejí.
- **Ruština ne** (rozhodnuto už v plánu V4).

### Fáze 45b – jazyky: přeložená data ✅ (17. 11. 2026) – **V4.2.2**
- **Názvy filmů z TMDB:** tabulka `film_translations` (cs, de, es, uk; migrace
  `20261118100000_film_translations.sql`). Import i admin panel si překlady berou **ve stejném dotazu** na TMDB
  (`append_to_response=translations`) – nic navíc. Starší filmy přeloží `scripts/translate.sh` (akce
  `translate` funkce `tmdb`, po dávkách 150 filmů; `import.sh` ji volá na konci sám).
  Španělština má přednost ze Španělska (web má es-ES), jinak latinskoamerická; němčina z Německa.
- **Web** načte při startu jedním dotazem `film_titles(lang)` (objekt JSON místo ~1 300 řádků) a přeloží
  data hned po načtení (`catalog-i18n.js`) – přehled, kolekce, hledání, Co dneska, Coming soon, watchlist,
  seznamy, profily, statistiky. Anglicky se nic navíc nestahuje.
- **Kolekce, kategorie, poznámky cest a obecné popisky** (Phase 1, Remake, Episode IV…) jsou v souborech
  `web/js/i18n/catalog.<jazyk>.json`: 116 kolekcí (název tam, kde se v daném jazyce říká jinak – Piráti
  z Karibiku, Smrtonosná past, Planet der Affen…; jinak jen popis), 11 kategorií, 78 poznámek cest a ~120
  popisků. Poznámky a popisky se hledají podle anglického textu – úprava v adminu tak překlad nerozbije, jen se
  do doplnění ukáže anglicky.
- **Hledání:** najde film podle přeloženého i anglického názvu (Kmotr i Godfather), funguje i v cyrilici
  (Чужий).
- **Admin panel bere data bez překladu** (`fetchUniverse(slug, { original: true })`) – editor by jinak uložil
  přeložené texty do databáze.
- **Patička** v jazyce aplikace (About / Terms / Privacy / Contact, věta o TMDB).
- **Terms a Privacy zůstávají anglicky** – pod nadpisem je v jiném jazyce krátká poznámka „stránka je jen
  anglicky, to hlavní najdeš na stránce O aplikaci“ (`js/legal.js`). Stránky nově berou i nastavení vzhledu
  z V4.0 (dřív jen starý přepínač ☾ / ☀).
- Ověřeno: migrace na lokálním Postgresu (i opakovaně, `film_titles` jako nepřihlášený), výběr překladů z TMDB
  (pořadí zemí, název stejný jako anglický se neukládá), `translate.sh` na falešných odpovědích (dávky, konec,
  výpis chyb), testy (`node --test` – nově hledání v cyrilici a podle anglického názvu, tvar souborů
  `catalog.*.json`), web v cs / de / es / uk na 320 / 390 / 1280 px bez přetečení.

#### Rozhodnutí ve fázi 45b
- **Názvy filmů v databázi, texty kolekcí v souborech webu** – filmů přibývá z aplikace (požadavky, admin)
  a TMDB je přeloží samo; texty kolekcí píšu ručně spolu se seedem a s webem se i verzují.
- **Překládá se v prohlížeči, ne v SQL** – jedna mapa názvů na celé sezení místo úprav desítky databázových
  funkcí; angličtina zůstane beze změny a bez zátěže.
- **Popisy filmů (overview) se ukládají, ale zatím neukazují** – web je nikde nezobrazuje; připraveno pro detail
  filmu.
- **Vlastní jména sérií zůstávají** (Iron Man, Deadpool…), překládají se jen obecné popisky a názvy, které se
  v daném jazyce opravdu říkají jinak.
- **Požadavky (hledání v TMDB) zůstávají anglicky** – TMDB najde film i podle českého názvu, výsledky jsou
  pro admina.
- **Terms a Privacy se nepřekládají** – závazná je jedna verze; shrnutí v jazyce aplikace je na stránce About.

### Fáze 46a – editor a požadavky ✅ (17. 11. 2026) – **V4.3.1**
- **Jeden editor pro admina i uživatele** (`web/js/views/collection-editor.js`): řádek filmu s oddílem (Section),
  sérií (Series), popiskem (Label), šipkami pořadí a odebráním; v adminu navíc pořadí v příběhu, volitelný,
  poznámka u cesty a obal. Editor jen drží stav – ukládá stránka, která ho používá.
- **Admin – úprava kolekce s jedním Save:** změny údajů kolekce, kategorií i filmů se sbírají, upravený řádek
  se zvýrazní, odebraný film zůstane přeškrtnutý s **Undo**; dole se drží lišta „Unsaved changes: 3 ·
  Discard · Save“. Save nejdřív uloží nové filmy do katalogu (Edge Function `admin`, `add-film` – i s překlady)
  a pak vše ostatní **jednou databázovou funkcí v jedné transakci** (`admin_save_collection`, migrace
  `20261118110000_editor_requests.sql`). Při odchodu s neuloženými změnami se stránka zeptá (i při zavření karty).
- **Hledání filmu se po přidání nesmaže** – výsledky zůstanou, u přidaného „✓ Added“, dalším klepnutím se film
  z editoru zase odebere. Nový film se zařadí podle data premiéry (u cesty na konec), jako dřív.
- **Požadavky:** třetí druh **Own collection** – vlastní kolekce z libovolných filmů s názvem (i filmy, které už
  v MMD jsou). U kolekce ze série i vlastní kolekce uživatel v editoru nastaví **pořadí, Section, Series
  a Label**; vynechaný díl série jde vrátit tlačítkem pod editorem. Názvy a texty se kontrolují zakázanými slovy.
- **Schválení požadavku na kolekci** v admin panelu ve stejném editoru, předvyplněné od uživatele: správce
  doladí pořadí a pole, přidá další filmy hledáním, zvolí studia (*Also add to*) a vytvoří kolekci
  (`create-collection`); filmy, které v editoru nezůstaly, se zamítnou.
- **Limit filmů v požadavku 20 → 30** (Edge Function `requests` i web).
- Drobnost: tmavší zelená u vybraných tlačítek ve světlém režimu (kontrast 4,5 : 1).
- Ověřeno: migrace na lokálním Postgresu (uložení najednou, změna pořadí, nový a odebraný film, záznam pro
  sync-seed, druhé uložení stejného stavu nic nezmění, ne-admin dostane chybu, vlastní kolekce bez názvu
  neprojde), webové testy editoru (změny, Undo, hledání zůstává, otázka při odchodu, Save s přidanými filmy,
  Discard), požadavek na vlastní kolekci a na sérii (pořadí a pole v odeslaných datech), schválení v adminu
  (předvyplnění, zamítnutí odebraných), telefon 390 px bez přetečení, axe ve světlém i tmavém režimu.

#### Rozhodnutí ve fázi 46a
- **Uložení databázovou funkcí, ne novou akcí Edge Function** – funkce běží s právy správce, takže dál platí
  pravidla RLS i triggery, které značí změny pro sync-seed; jedna transakce = buď vše, nebo nic. Edge Function
  je potřeba jen na stažení nového filmu z TMDB.
- **Mění se jen opravdu změněné řádky** – sync-seed tak přepíše v seedu jen to, co se změnilo.
- **Odebraný film zůstane do uložení vidět** (přeškrtnutý s Undo) – omyl jde vrátit bez Discard všeho.
- **Uživatel v požadavku nemá pořadí v příběhu, volitelný ani obal** – to doladí správce; uživatel řeší jen
  to, co o kolekci ví (pořadí a pojmenování skupin).
- **Vlastní kolekce smí obsahovat filmy, které už v MMD jsou** – patří do nové kolekce stejně jako díly série.

### Fáze 46b – nástroje a westerny ✅ (18. 11. 2026) – **V4.3.2**
- **Stavitel kolekcí** (admin panel, záložka *Builder*, `web/js/views/admin-builder.js`): zdroj **Person**
  (filmografie z TMDB), **Two people** (společné filmy = *Together* a sólovky každého), **Studio** (produkční
  společnost) nebo **Keyword** (klíčové slovo TMDB). Filtry: role (herectví / režie / scénář), u dvou osob
  *Together only* / jen jedna osoba, minimální počet hlasů, od–do roku, bez dokumentů, skrýt filmy, které už
  v MMD jsou. Předvybrané je, co projde filtrem a v MMD ještě není. Kolekce se založí stejnou akcí jako schválení
  požadavku (`create-collection`, nově i s typem kolekce) – oddíly bez dělení, po desetiletích nebo
  *Together / jméno osoby* (pojmenovatelné). Nové akce Edge Function `admin`: `people-search`, `person-films`,
  `company-search`, `keyword-search`, `discover-films`.
- **Ukazatel cíle** v přehledu admin panelu: počet filmů v katalogu a pruh k dalšímu cíli (2 000, pak po 500).
- **Balíčky kolekcí** (`supabase/packs/*.json`, `scripts/add-pack.sh` + `add-pack.mjs`): obsah verze přichází
  jako balíček ve formátu seedu. Skript nejdřív propíše do seedu změny z aplikace (sync-seed), pak přidá nové
  kolekce na konec seedu a existujícím doplní kategorie / popis – jako text, ostatní řádky se nemění – a kolekce
  naimportuje. Jde spustit opakovaně. Seed tak zůstává jediný zdroj pravdy a ve zipu dál není.
- **Kategorie Western** 🤠 (migrace `20261118120000_western.sql`) a balíček `v4.3.2-westerns.json`:
  **Bud Spencer & Terence Hill** (17 společných filmů + sólovky jako volitelné: Piedone, Nobody…, série Trinity
  a Flatfoot), **Sergio Leone** (dolarová trilogie, trilogie Tenkrát…, Colossus of Rhodes a My Name Is Nobody
  volitelně), **Django**, **The Magnificent Seven** (Sedm samurajů volitelně), výběry **Western Classics** (21),
  **Spaghetti Western** (19) a **Modern Westerns** (21). Winnetou dostal kategorii Western a krátký popis.
  Celkem ~95 nových filmů (část už v katalogu byla). Překlady názvů a popisů ve všech čtyřech jazycích.
- Ikony kategorií u achievementů fanoušků pro všechny kategorie (dřív jen pět původních).
- Ověřeno: migrace na lokálním Postgresu (i opakovaně), `add-pack` na kopii seedu (nové kolekce, Winnetou,
  podruhé beze změny, CRLF), testy (`node --test` – 54), webové testy stavitele (dvě osoby, Together, filtr,
  založení se skupinami, studio s řazením), ukazatel cíle, telefon bez přetečení.

#### Rozhodnutí ve fázi 46b
- **Obsah jako balíček, ne přepsaný seed** – seed u Adama obsahuje změny z aplikace, které tady nemám; balíček
  se do něj jen přidá. Další části V4.3 přijdou stejně (`v4.3.5-…json`).
- **Filmy v balíčku podle názvu a roku** (bez TMDB ID) – import hledá rok premiéry, pak libovolné vydání,
  pak bez roku; co nesedí, je v reportu a opraví se v adminu (editor) nebo doplněním `"tmdb"`.
- **Sólovky Buda a Terence jako volitelné** – kolekce je hlavně o dvojici; sólovky se do postupu nepočítají.
- **Stavitel nezakládá typ Director** – ten přijde ve V4.3.5 (původně V4.3.3); Sergio Leone je zatím série.
- **Řazení ve stavitelské kolekci po skupinách** (Together → první osoba → druhá), uvnitř podle premiéry – oddíly
  v pohledu kolekce tak drží pohromadě.

### Fáze 46c – odpovědi na požadavky a podobné kolekce ✅ (18. 11. 2026) – **V4.3.3**
- **Důvod zamítnutí** (migrace `20261118130000_request_answers.sql`): film v požadavku má `reject_reason`
  (kód) a `reject_note` (poznámka správce, ≤ 300 znaků). Důvody: *Needs changes*, *A similar collection already
  exists*, *Already in My Movie Diary*, *Already requested*, *Not released yet*, *Not a movie*, *Doesn't fit*,
  *Other reason* (+ interní *left_out* = správce film při schválení kolekce vynechal). Web je uživateli přeloží do
  jeho jazyka; poznámka zůstává, jak ji správce napsal.
- **Admin:** u požadavku na kolekci výběr důvodu + poznámka vedle *Reject request* (výchozí *Needs changes*,
  bez potvrzovacího okna – rozmyšlené je to výběrem důvodu); u požadavku na filmy důvod pro zamítnuté filmy
  (výchozí *Other*). Edge Function `admin` (`request-decide`) přijímá `reason`, `note` a `only_this`.
- **Moje požadavky:** u zamítnutého filmu nebo kolekce důvod a poznámka, štítek **New answer** u rozhodnutí od
  minulé návštěvy stránky a u zamítnutého požadavku na kolekci **Edit and send again** – filmy (v pořadí,
  se Section / Series / Label), název i poznámka se vrátí do formuláře, uživatel upraví a pošle jako nový
  požadavek (nebo nemusí).
- **Podobné kolekce** – databázová funkce `similar_collections(tmdb_ids, name)`: kolekce, které mají aspoň
  2 filmy z výběru a zároveň aspoň polovinu výběru (nebo polovinu svých filmů), anebo podobný název (bez
  „The“ / „Collection“, jeden obsahuje druhý). Uživatel ji vidí při skládání kolekce („A similar collection is already
  in My Movie Diary: Alien – 2 of these movies (of 4)“) – jen upozornění, poslat jde dál. Správce ji vidí u požadavku na kolekci (s odkazem do
  editoru a jedním klikem nastaveným důvodem *similar* s názvem kolekce) a ve staviteli kolekcí.
- Ověřeno: migrace na lokálním Postgresu (i opakovaně, funkce pro anon i přihlášené), webové testy (odpověď,
  New answer, Edit and send again, upozornění uživatele i správce, zamítnutí s důvodem jen u daného
  požadavku), `node --test` (54), telefon bez přetečení.

#### Rozhodnutí ve fázi 46c
- **Přidáno teď, obsah se posunul** – před velkým přidáváním přijde víc požadavků; uživatel má vědět, proč
  neprošly, a duplicitní kolekce je lepší zachytit dřív, než vzniknou.
- **Důvod jako kód, ne text** – přeloží se do jazyka uživatele; vlastní slova jdou do poznámky.
- **Zamítnutí požadavku na kolekci platí jen pro tento požadavek** (`only_this`) – dřív se film zamítl i ve
  všech ostatních čekajících požadavcích (u kolekce chyba – film může patřit jinam). Zamítnutí u požadavku na
  filmy dál platí pro film všude (jde o film, ne o kolekci).
- **„Poslat znovu“ = nový požadavek** – starý zůstává zamítnutý v historii; limity (30 filmů, 5 čekajících)
  platí dál.
- **Uživatel vidí jen podobné série a cesty nebo shodu názvu** – studia a žánrové výběry sdílí filmy se
  vším, upozornění by pak bylo pořád. Správce vidí všechny typy.
- **„New answer“ podle prohlížeče** (`localStorage`, čas minulé návštěvy) – bez nové tabulky; na jiném zařízení
  se štítek ukáže ještě jednou.

### Fáze 46d – překlady kolekcí a průvodce ✅ (18. 11. 2026) – **V4.3.4**
- **Chyba, kterou to řeší:** názvy filmů se od V4.2.2 překládají z TMDB, ale **názvy kolekcí** jsem tehdy přeložil
  ručně do `catalog.<jazyk>.json` – u Happy Death Day doslova („Šťastný den smrti“ místo distribučního
  „Všechno nejhorší“). Opraveno v souboru (i „Univerzum V zajetí démonů“, „Plivu na tvůj hrob“, německy
  „Happy Deathday“) a hlavně přidán nástroj, aby se to dalo hlídat a opravovat bez nového vydání.
- **Opravy v databázi** (migrace `20261119100000_collection_translations.sql`): tabulka `universe_translations`
  (kolekce × jazyk: název, popis, zdroj `manual` / `tmdb`) a funkce `collection_texts(lang)`. Web bere
  **databáze → soubor → angličtina**, po jednotlivých polích (oprava jen názvu nechá popis ze souboru).
- **Admin – záložka Translations** (`web/js/views/admin-translations.js`, logika `web/js/collection-texts.js`):
  u každé kolekce a jazyka název a popis, odkud jsou (*Edited*, *From TMDB*, *Default*, *English*), filtr
  *All / Differences / Untranslated*, výběr jazyka, hledání. **Check with TMDB** (nová akce `collection-names`
  Edge Function `admin`) stáhne název série v každém jazyce (bez „kolekce / Filmreihe / Colección“) a ukáže, kde
  se liší: **Use** převezme název z TMDB, **Keep ours** potvrdí náš (už se neukáže), pole jde přepsat a uložit.
  **Use TMDB for N untranslated** převezme návrhy u kolekcí, které jsou zatím jen anglicky.
- **Nové kolekce ze série TMDB** (schválený požadavek, *Suggested new collections*) dostanou přeložený název
  a popis z TMDB hned při založení (`source = 'tmdb'`).
- **Průvodce pro nováčky** (`web/js/guide.js`, `web/js/views/guide.js`): při první návštěvě přehledu prohlídka
  v deseti krocích (kolekce, záložky, hledání, Coming soon, watchlist, požadavky, profil, ⚙) – stránka se
  ztmaví a „světlo“ ukáže na dané tlačítko, na telefonu na spodní lištu. Při prvním otevření kolekce druhá
  prohlídka tlačítek u filmů (+, −, ☆, ☰, hodnocení, postup, pořadí). Nepřihlášený vidí kratší verzi
  s pozvánkou k registraci. Ovládání i klávesnicí (→ ← Esc), fokus zůstává v kartičce. Co uživatel viděl,
  si pamatuje prohlížeč (`mmd-guide`).
- **Nápověda** (`#/help`, `web/js/views/help.js`): tlačítka v kostce (ukázky, jak vypadají v aplikaci),
  osm oddílů – začínáme, označování filmů, watchlist / hodnocení / seznamy, úrovně, přátelé a soukromí,
  požadavky, **pravidla (co je zakázané)**, nastavení – a *Take the tour again*. Odkaz v patičce, v okně ⚙
  a na konci prohlídky. Vše v pěti jazycích.
- Ověřeno: migrace na lokálním Postgresu (i opakovaně; anon ani běžný uživatel zapisovat nesmí), webové testy
  záložky Translations (kontrola, Use, Keep ours, hromadné převzetí, ruční úprava, návrat na soubor = smazání
  opravy, český web pak ukáže „Všechno nejhorší“), prohlídky na počítači, telefonu i bez přihlášení,
  v pěti jazycích na 320 px (kartička vždy celá na obrazovce), axe bez chyb (světlý i tmavý režim),
  `node --test` (64).

#### Rozhodnutí ve fázi 46d
- **Opravy v databázi, výchozí překlady dál v souborech** – soubory se verzují s webem a fungují i bez migrace;
  oprava jednoho názvu ale nemá čekat na vydání.
- **Návrh z TMDB jen u sérií** – žánrové výběry, studia a cesty v TMDB nejsou (jsou to naše názvy).
  Série TMDB se bere z `universes.tmdb_collection_id`, jinak ze série, do které patří aspoň polovina filmů
  kolekce (MCU tak nedostane návrh „Avengers“). Když TMDB překlad série nemá, vezme se název prvního filmu –
  jen když se kolekce jmenuje stejně jako první film (Happy Death Day, Saw; ne MCU → „Iron Man“).
- **Kontrola na tlačítko, ne automaticky** – správce rozhoduje; TMDB má občas i horší překlad než my.
- **„Keep ours“ = ruční potvrzení** – rozdíl se pak už neukazuje, ani po další kontrole.
- **Prohlídka jako ztmavení se světlem, ne bubliny všude** – jedna věc najednou, funguje na telefonu i počítači
  (cíl je pro každou velikost jiný prvek). Krok, jehož tlačítko na stránce není, se přeskočí.
- **Prohlídka jednou pro každého** – i stávající uživatelé ji uvidí jednou (jde přeskočit jedním klepnutím).
- **Pravidla v nápovědě srozumitelně, závazné jsou podmínky** – odkaz na Terms of Service zůstává.

### Fáze 46e – režiséři a klasika ✅ (18. 11. 2026) – **V4.3.5**
- **Typ kolekce Director** (migrace `20261120100000_directors.sql` – `universes.kind` nově i `director`):
  na přehledu záložka **Directors** mezi Studios a Genre picks (s popiskem), na kartě a v záhlaví kolekce
  odznak **🎬 Director**, filmy po desetiletích (oddíly 1990s, 2000s…). Admin: typ v editoru kolekce, filtr
  v seznamu kolekcí, stavitel nabídne typ Director sám, když je zdroj osoba s rolí režie. Upozornění na podobnou
  kolekci (V4.3.3) bere režiséry jako série. U požadavku na film navrhne Edge Function `admin` i kolekci
  režiséra (podle režiséra filmu v TMDB – stejné jméno jako kolekce).
- **Achievement Auteur** 🎥 – dokončené kolekce režisérů, úrovně 1 / 3 / 5 (zkrácené na počet režisérů v katalogu,
  jako Pathfinder). Počítá ho web, databáze se nemění.
- **Balíček `v4.3.5-directors.json`** (17 kolekcí, 426 řádků, ~330 nových filmů – katalog ~1 790):
  - režiséři: **Christopher Nolan** (13, i The Odyssey 2026), **Quentin Tarantino** (10), **Stanley Kubrick** (13,
    dva první volitelně), **Alfred Hitchcock** (38, 23 povinných – rané britské a vzácnější volitelně),
    **Steven Spielberg** (35, Duel volitelně, i Disclosure Day 2026), **Tim Burton** (21, Ukradené Vánoce volitelně),
    **Wes Anderson** (13, Henry Sugar volitelně), **David Fincher** (13, i The Adventures of Cliff Booth – premiéra
    26. 11. 2026, do té doby v Coming soon), **Denis Villeneuve** (12, Duna: Část třetí jako chystaná, dva první
    volitelně), **Akira Kurosawa** (23, 17 povinných); **Sergio Leone** se přepne ze série na režiséra (`update`);
  - **Best Picture Winners** – všech 98 vítězů Oscara za nejlepší film (Wings 1927 – One Battle After Another 2025),
    oddíly po desetiletích (typ Genre pick, kategorie Drama);
  - studia **Universal Monsters** (26, slabší pokračování volitelně, pohled By series = Dracula, Frankenstein,
    Mumie…) a **Hammer Films** (34);
  - **Louis de Funès** (26 – Četník, Fantomas, Grande Vadrouille…) a **Jean-Paul Belmondo** (28) jako série;
  - cesty **Nolan Essentials** (9 kroků) a **Oscar Essentials** (14 kroků) s poznámkami.
  Překlady názvů, popisů, poznámek cest a popisků (1920s, 1930s, TV movie, Mumie, Četník…) ve všech čtyřech jazycích.
- Ověřeno: migrace na lokálním Postgresu (i opakovaně, neznámý typ odmítne), `add-pack` na aktuálním seedu
  (17 nových kolekcí, Sergio Leone → director, podruhé beze změny), testy (`node --test` – 66, nově Auteur
  a platnost balíčku V4.3.5), webové testy přehledu ve třech jazycích (záložka, odznak, oddíly, cesta), telefon
  320–390 px bez přetečení.

#### Rozhodnutí ve fázi 46e
- **Director jako typ kolekce, ne kategorie** – režisér je druh kolekce (jako studio), žánr se dál určuje
  kategoriemi (Nolan = Sci-fi + Crime & Thriller).
- **Herci (de Funès, Belmondo, Bud & Terence) zůstávají sériemi** – samostatný typ „Actor“ by měl jen pár
  kolekcí; až jich bude víc, dá se přidat stejně jako Director.
- **Best Picture Winners jako Genre pick** – je to kurátorský výběr, ne série ani studio; 98 filmů všech
  povinných je výzva pro completionisty.
- **Nolan Essentials místo „Nolan in Order“** – pořadí vydání už ukazuje kolekce režiséra; cesta má smysl jako
  doporučené pořadí, kde začít (od Inception po Tenet).
- **Hitchcock a Kurosawa ne kompletně** – oba natočili přes 30 filmů; povinné jsou ty podstatné, zbytek volitelně,
  aby šla kolekce dokončit.
- **Chystané filmy rovnou v kolekci** (Cliff Booth, Duna: Část třetí) – import je uloží jako chystané a v den
  premiéry se započítají samy.

### Fáze 46f – série a monstra ✅ (18. 11. 2026) – **V4.3.6**
- **Jen obsah** – bez migrace a beze změn Edge Functions; balíček `v4.3.6-series-monsters.json` (55 kolekcí,
  357 řádků, ~240 nových filmů → katalog ~2 030, **cíl 2 000 splněn** už touto částí):
  - **komedie:** Police Academy, The Naked Gun (i 2025), Hot Shots!, Austin Powers, American Pie (spin-offy
    volitelně), Home Alone (3+ volitelně), Night at the Museum, Rush Hour, Bad Boys, Beverly Hills Cop,
    The Hangover, **Meet the Parents** (místo Scary Movie, které už v katalogu je);
  - **akční:** The Expendables, Taken, The Transporter, The Equalizer, Underworld, Ip Man, Has Fallen,
    Dirty Harry, Death Wish, **The Raid** (místo Riddicka);
  - **sci-fi a fantasy:** Dune (Lynch + Villeneuve), Tron (i Ares), Letopisy Narnie, Divergence, Mortal Kombat
    (i II z roku 2026), The Mummy + The Scorpion King, Cloverfield, A Quiet Place, Tremors, Jaws;
  - **horory:** Child's Play, Paranormal Activity, Evil Dead, Candyman, Poltergeist, Hostel, Jeepers Creepers,
    28 Days Later (i The Bone Temple), Romero's Living Dead, Phantasm, Hannibal Lecter a navíc **It, Smile,
    Sinister, Pet Sematary, Gremlins** (místo Hellraiseru, Exorcisty, Omenu a [REC], které už v katalogu jsou);
  - **monstra:** **Godzilla** (36 – povinná podstatná díla každé éry, zbytek volitelně; oddíly Shōwa / Heisei /
    Millennium / Reiwa / Hollywood, MonsterVerse jako série uvnitř), **King Kong** (i MonsterVerse);
  - studia **A24** (29), **Blumhouse** (22), **Amblin Entertainment** (24), **Toho** (23) – výběr, oddíly po desetiletích;
  - cesta **Kaiju 101** (12 kroků, i Pacific Rim, který přidal kamarád).
- Překlady: popisy všech kolekcí, poznámky cesty a popisky (éry Godzilly…) ve čtyřech jazycích. **Názvy jen tam,
  kde je místní název jistý** (Policejní akademie, Bláznivá střela, Sám doma, Mizerové, Čelisti…); ostatní se
  ukážou anglicky, dokud je správce nepřevezme z TMDB (Translations → Check with TMDB → *Use TMDB for untranslated*).
- Ověřeno: `add-pack` na seedu s balíčkem V4.3.5 (55 nových kolekcí, podruhé nic), `node --test` (67 – nově
  platnost balíčku V4.3.6), webové testy (přehled, Godzilla s érami, cesta, studio) v češtině, ukrajinštině
  a angličtině na 320–1280 px.

#### Rozhodnutí ve fázi 46f
- **Série od kamaráda se neduplikují** – Scary Movie, Hellraiser, The Exorcist, The Omen, [REC], Riddick
  a Pacific Rim vypadly a nahradily je jiné; slugy nových kolekcí odpovídají tomu, co by vytvořil admin panel,
  takže kolekce se stejným názvem `add-pack` přeskočí.
- **Názvy kolekcí v jiných jazycích přes TMDB** – nástroj z V4.3.4 je spolehlivější než můj odhad místních
  názvů; ručně jen ty jisté.
- **Godzilla v oddílech podle ér, americké filmy na konci** – oddíly v pořadí vydání se nestřídají
  (MonsterVerse a Reiwa by se jinak prolínaly).

### Fáze 46g – anime a česká klasika ✅ (18. 11. 2026) – **V4.3.7**
- **Migrace `20261121100000_anime_czech.sql`** – jen dvě nové kategorie **Anime** 🎌 (barva #f43f5e, hned za
  Animation) a **Czech & Slovak** 🇨🇿 (#2563eb, na konci). Musí být dřív než import – kolekci s neznámou
  kategorií import odmítne. Edge Functions beze změny. Web: ikony kategorií pro achievementy fanoušků
  a překlady názvů kategorií.
- **Balíček `v4.3.7-anime-czech.json`** (19 kolekcí, 226 řádků, ~190 nových filmů → katalog ~2 220):
  - **anime:** režiséři **Makoto Shinkai** (8), **Mamoru Hosoda** (9, Digimon a One Piece volitelně, i Scarlet 2025),
    **Satoshi Kon** (4); série **Evangelion** (The End + Rebuild), **Ghost in the Shell** (dva filmy Oshiie,
    zbytek volitelně), **Pokémon** (23 filmů + Detektiv Pikachu volitelně), **Dragon Ball** (4 filmy éry Super
    povinně, 17 klasických volitelně), **Detective Conan** (28 filmů 1997–2025); výběr **Anime Classics** (24);
    studio **Cartoon Saloon** (5, kategorie Animation); **Studio Ghibli** dostane kategorii Anime (`update`);
  - **česká a slovenská klasika:** **Slunce, seno…** (3), **Básníci** (6), **Anděl Páně** (2), **Saxána** (2),
    **Zdeněk & Jan Svěrák** (19 – Smoljak & Svěrák, Cimrman, Jan Svěrák), výběry **České pohádky** (21)
    a **Československá nová vlna** (16);
  - cesty **Anime Starter** (10 kroků od Totora po Perfect Blue) a **Czech Classics** (12 kroků od Limonádového
    Joea po Musíme si pomáhat).
- České filmy jsou v balíčku pod **původními názvy** (TMDB je najde podle původního názvu); v aplikaci se ukážou
  v jazyce uživatele z TMDB – česky česky, jinde podle překladu TMDB (často anglicky).
- Ověřeno: migrace na lokálním Postgresu (i opakovaně), `add-pack` na seedu s balíčky V4.3.5 a V4.3.6
  (19 kolekcí, Ghibli + Anime, podruhé nic), `node --test` (68 – nově platnost balíčku V4.3.7), webové testy
  (filtr Anime a Czech & Slovak, kolekce, cesta, achievementy fanoušků) v češtině, němčině a angličtině
  na 320–1280 px.

#### Rozhodnutí ve fázi 46g
- **Anime jako vlastní kategorie vedle Animation** – Animation zůstává západní animaci (Disney, Pixar…);
  Ghibli je v obou. Kategorie se dá filtrovat a má vlastní achievement fanouška.
- **Shinkai, Hosoda a Kon jako režiséři** (typ z V4.3.5), Pokémon, Dragon Ball a Conan jako série.
- **Dragon Ball: povinné jen filmy éry Super** – staré filmy z let 1986–1996 jsou mimo kánon a je jich 17;
  jako volitelné nezdržují dokončení.
- **České série pod českými názvy i v angličtině** (Slunce, seno…, Básníci) – anglické názvy by nikdo neznal;
  výběry a cesty mají anglický název a překlady.
- **Svěrákovi jako jedna kolekce otce a syna** – filmy podle scénářů Zdeňka Svěráka a filmy Jana Svěráka;
  Vesničko má středisková (režie Menzel, scénář Svěrák) patří k nim.

### Fáze 46h – žánrové výběry a cesty ✅ (18. 11. 2026) – **V4.3.8, konec V4.3**
- **Jen obsah** – bez migrace a beze změn Edge Functions (jen existující kategorie). Balíček
  `v4.3.8-genre-picks.json` (21 kolekcí, 317 řádků, ~215 nových filmů → katalog ~2 430):
  - **19 žánrových výběrů** po 14–17 filmech: 90s Action, Disaster Movies, Sports Movies, Musicals, Biopics,
    Mafia & Gangster, Prison Movies, Courtroom Dramas, Spy Movies (mimo Bonda, Bournea a Mission: Impossible),
    Survival, Post-apocalyptic, Alien Invasion, AI & Robots, Sword & Sandal, Rom-coms, Coming of Age,
    Spoof & Parody, Buddy Cop, Dog Movies;
  - cesty **Western Starter** (10 kroků od Dostavníku po Opravdovou kuráž) a **Comedy Classics** (12 kroků
    od Někdo to rád horké po Paddingtona 2).
  Výběry záměrně sahají i po filmech z dřívějších částí (Rocky, Titanic, Gladiator, Oppenheimer…) – proto byly
  na konci. Názvy, popisy a poznámky cest ve všech čtyřech jazycích.
- Ověřeno: `add-pack` na seedu se všemi balíčky V4.3.5–V4.3.7 (21 nových kolekcí), `node --test` (69 – nově
  platnost balíčku V4.3.8: jen existující kategorie), webové testy v češtině, španělštině a angličtině na 320–1280 px.

#### Shrnutí V4.3 (14.–18. 11. 2026)
- Katalog **z 1 264 na ~2 430 filmů** (z toho ~200 přidal kamarád přes požadavky), přes 130 nových kolekcí;
  nové typy a kategorie: **Director**, **Western**, **Anime**, **Czech & Slovak**.
- Nástroje, které zůstávají pro další cíle (2 500, 3 000…): editor kolekcí s jedním Save, stavitel kolekcí
  (osoba, dvě osoby, studio, klíčové slovo), balíčky `add-pack`, odpovědi na požadavky s důvodem, upozornění
  na podobné kolekce, překlady kolekcí s kontrolou proti TMDB, průvodce a nápověda.
- Další na řadě: **V4.4 – výhody za úroveň a odznaky**.

### Fáze 47 – výhody za úroveň a odznaky ✅ (18. 11. 2026) – **V4.4**
- **Úroveň v databázi** (migrace `20261122100000_level_perks.sql`): `compute_user_xp` počítá XP přesně jako web
  (nové filmy, opakování, dokončené kolekce, všechny achievementy včetně fanoušků kategorií, Pathfinder a Auteur),
  `level_from_xp` stejný vzorec úrovní. Výsledek se ukládá do `user_progress`; každé zhlédnutí ho označí jako
  zastaralý (trigger jednou za příkaz – i hromadné „Seen before“), přepočítá se při další kontrole limitu,
  nejpozději po dni (změny katalogu, premiéry).
- **Shoda JS × SQL ověřená**: 25 náhodných scénářů (30–400 filmů, 3–60 kolekcí všech typů, kategorie, volitelné
  a chystané filmy, Seen before, opakování) – XP i úroveň z `computeAchievements` a z `compute_user_xp` se
  shodují do bodu; vzorec `xpForLevel` pro úrovně 1–60 taky. `tests/perks.test.mjs` hlídá, že tabulka výhod
  a konstanty XP jsou v JS a SQL stejné.
- **Výhody za úroveň** (tabulka podle plánu – úroveň 1 = dnešní limity, nikomu se nic nesníží):

  | Úroveň | Otevřené požadavky | Filmů v požadavku | Filmů v seznamu | Seznamů |
  |---|---|---|---|---|
  | 1 Extra | 5 | 30 | 300 | 50 |
  | 5 Stunt Double | 6 | 30 | 400 | 50 |
  | 10 Lead Actor | 7 | 40 | 500 | 60 |
  | 16 Producer | 8 | 40 | 600 | 70 |
  | 20 Studio Head | 9 | 50 | 800 | 80 |
  | 25 Legend | 10 | 50 | 1 000 | 100 |

  Hlídá je **Edge Function `requests`** (`user_perks` – filmy v požadavku, nevyřízené požadavky) a **triggery
  seznamů** (`check_list`, `check_list_item` – počet seznamů, filmy v seznamu). Bez migrace platí základní limity.
- **Web** (`web/js/perks.js`): limity z `my_perks()`; v profilu sbalitelná sekce **Výhody za úroveň** – co teď
  smím, co odemkne další úroveň (s počtem chybějících XP) a tabulka všech úrovní; u hlášky o limitu věta
  „Úroveň 10 ho zvedne na 40“. Stránka Požadavky, Seznamy a okno „Přidat do seznamu“ berou limity podle úrovně.
- **Odznak Elite ★** (`user_badges`, `web/js/badges.js`): jen ozdoba – zlatý štítek u nicku na veřejném profilu,
  mezi přáteli, u autora seznamu (komunita, detail seznamu) a hvězda u vlastního nicku v hlavičce. Přiděluje
  a odebírá jen správce (admin → Users: tlačítko *Make Elite*, filtr ★ Elite; u uživatele i úroveň z databáze).
  Odznaky se načítají jedním dotazem `badges_for` podle nicků na stránce.
- Nápověda a průvodce zmiňují, že limity rostou s úrovní, a co je Elite. Vše v pěti jazycích.
- Ověřeno: migrace na lokálním Postgresu (i opakovaně; limit seznamů 50 → 100 na úrovni 25; anon ani uživatel
  nesmí volat výpočet XP ani si přidat Elite; `stale` po zhlédnutí), `node --test` (73), webové testy
  (výhody v profilu na úrovni 12, požadavky s limitem 40, Elite v hlavičce / u přátel / na profilu, admin
  přidá Elite), axe bez chyb ve světlém i tmavém režimu, telefon 320 px bez přetečení.

#### Rozhodnutí ve fázi 47
- **Limity hlídá databáze, ne prohlížeč** – XP počítá SQL stejně jako web; ruční shoda ověřená na náhodných
  datech, konstanty hlídá test. Úroveň v hlavičce dál počítá web (okamžitě po +1), limity podle databáze.
- **Uložená úroveň místo výpočtu při každém filmu v seznamu** – přidání 300 filmů do seznamu by jinak počítalo
  XP 300×. Zhlédnutí úroveň jen označí; přepočet až při další kontrole limitu.
- **„Dnes“ pro chystané filmy podle Europe/Prague** – web bere místní čas prohlížeče; rozdíl je nanejvýš pár
  hodin v den premiéry.
- **Elite jako obecná tabulka odznaků** – další odznaky (např. Tester, Founder) půjdou přidat jen rozšířením
  povolených hodnot.
- **Elite nemění limity** – je to čistě ozdoba, aby nevznikal tlak na správce.

### Fáze 47a – animáky ✅ (18. 11. 2026) – **V4.4.1**
- **Jen obsah** – bez migrace a beze změn Edge Functions (jen existující kategorie a typy). Balíček
  `v4.4.1-animation.json` (28 kolekcí, 371 řádků, ~295 nových filmů → katalog ~2 740):
  - **série:** Looney Tunes (klasické sestřihy, Space Jam, Back in Action, The Day the Earth Blew Up a **Coyote
    vs. Acme** – v kinech od 28. 8. 2026), Tom a Jerry, Scooby-Doo, Šmoulové, Želvy nindža, SpongeBob, Sonic,
    Garfield, Alvin a Chipmunkové, Peanuts, Medvídek Pú;
  - **studia:** DisneyToon Studios (pokračování Disneyho – Lví král II, Goofy, Zvonilka, Letadla), Warner Bros.
    Animation, Netflix Animation, Nickelodeon Animation;
  - **režiséři:** Don Bluth, Karel Zeman, Jan Švankmajer;
  - **výběry:** Česká animace (od Trnky po Myši patří do nebe), Best Animated Feature Winners (všech 25 do
    KPop Demon Hunters), World Animation, Animation for Grown-ups, Cartoons on the Big Screen;
  - **anime:** One Piece, Naruto, My Hero Academia, Demon Slayer a výběr Modern Anime.
  Filmy vydané rovnou na video (Tom a Jerry, Scooby-Doo, Garfield…) jsou **volitelné** – nezdržují dokončení.
- **Kontrola seedu od kamaráda** (21 nových kolekcí přes požadavky): v balíčku `update` nové krátké popisy
  (místo dlouhých textů z TMDB), **R & Revenge** a **New French Extremity** jsou žánrový výběr, ne série;
  všech 21 kolekcí má překlady ve čtyřech jazycích. Co balíček opravit neumí (jen ručně v admin panelu):
  20 filmů R & Revenge omylem přidaných i do **Warner Bros.** (série „R & Revenge“) – odebrat.
- Ověřeno: `add-pack` na aktuálním seedu (28 nových, 21 upravených, podruhé nic), `node --test` (74 – nově
  platnost balíčku V4.4.1), webové testy (záložky typů, kolekce se skupinami a překlady) v češtině, němčině,
  angličtině a ukrajinštině na 320–1280 px.

#### Rozhodnutí ve fázi 47a
- **Série animovaných postaviček zvlášť, i když filmy jsou ve studiích** – Space Jam je ve Warner Bros.
  i v Looney Tunes, Shrek v DreamWorks; série se dokončí jako celek (achievementy, XP).
- **DTV filmy volitelné, studio DisneyToon celé povinné** – u studia jsou pokračování na videu to hlavní.
- **České animované filmy pod původními názvy** (jako ve V4.3.7) – TMDB je najde podle původního názvu.
- **Výběr oscarových vítězů za animaci** sdílí filmy s Pixarem a Disneym (přidává jen 3 nové) – patří k sobě
  s Best Picture Winners z V4.3.5.

### Fáze 47b – režiséři, série a výběry ✅ (18. 11. 2026) – **V4.4.2**
- **Jen obsah** – bez migrace a beze změn Edge Functions. Balíček `v4.4.2-directors-series.json` (70 kolekcí,
  541 řádků, ~410 nových filmů → katalog **~3 150, cíl 3 000 splněn**):
  - **16 režisérů** po desetiletích: Martin Scorsese, James Cameron, Ridley Scott (včetně The Dog Stars),
    Joel & Ethan Coenovi (sólové filmy se štítkem jména), Guillermo del Toro, Peter Jackson, Sam Raimi,
    John Carpenter, David Lynch, Francis Ford Coppola, Bong Joon-ho, Park Chan-wook, Paul Thomas Anderson,
    Greta Gerwig (s chystanou Narnií – únor 2027), Edgar Wright a Miloš Forman (české filmy pod původními názvy);
    dokumenty jsou volitelné se štítkem *Documentary*;
  - **47 sérií** – komedie (Ocean's, Now You See Me, Pitch Perfect, Legally Blonde, Bill & Ted, Wayne's World,
    Ace Ventura, Bridget Jones, Mean Girls, Jackass…), akce a sci-fi (Hellboy, Highlander, Kick-Ass, Shaft,
    Starship Troopers, Independence Day, Universal Soldier, Sin City, 300, Crank…), horory (Blair Witch, Cube,
    The Crow, The Descent, Critters, Leprechaun, Zombieland, Addams Family) a rodinné (Herbie, Spy Kids, Diary
    of a Wimpy Kid, Freaky Friday, Free Willy, Babe, Stuart Little, Dr. Dolittle, Beethoven…);
  - **studio Neon** (Parazit, Titane, Anora, Longlegs…);
  - **výběry:** Film Noir (40. a 50. léta), Neo-noir, **Palme d'Or Winners** (všech 38 od roku 1990 až po
    Fjord z roku 2026), Cult Classics, Road Movies, Teen Comedies (bez filmů z výběru Coming of Age).
- Ověřeno: `add-pack` na seedu po V4.4.1 (70 nových, podruhé nic), `node --test` (75 – nově platnost balíčku
  V4.4.2: desetiletí režiséra sedí s rokem filmu), webové testy v češtině, němčině, angličtině a ukrajinštině
  na 320–1280 px.

#### Rozhodnutí ve fázi 47b
- **Coenovi jako jedna kolekce** – sólové filmy (Tragédie Macbetha, Drive-Away Dolls, Honey Don't!) patří k nim
  se štítkem jména, samostatné kolekce by měly po jednom až dvou filmech.
- **Malé série (2 filmy) jsou v pořádku** – Kick-Ass, Sin City nebo Crank se dokončí rychle a v hledání
  i na přehledu je dobré je mít jako celek.
- **Zlatá palma od roku 1990** – starší vítězové jsou často těžko k vidění; případně se doplní ve V4.4.3
  s velkými seznamy.

### Fáze 47c – velké seznamy a klasici ✅ (18. 11. 2026) – **V4.4.3**
- **Jen obsah** – bez migrace a beze změn Edge Functions. Balíček `v4.4.3-lists-masters.json` (16 kolekcí,
  404 řádků, ~285 nových filmů → katalog ~3 440):
  - **AFI's 100 Greatest American Films** (vydání 2007) v pořadí žebříčku – skupiny #1–25 … #76–100, u každého
    filmu štítek s pořadím (#1 Citizen Kane … #100 Ben-Hur);
  - **Best International Feature Winners** – všech 70 vítězů od roku 1956 (La Strada) po Sentimental Value
    (Oscar 2026), po desetiletích, se štítkem země (přeložené); české filmy pod původními názvy (Obchod na korze,
    Ostře sledované vlaky, Kolja);
  - **14 režisérů** po desetiletích: Ingmar Bergman (od Léta s Monikou), Federico Fellini, Andrej Tarkovskij,
    Wong Kar-wai, Jasudžiró Ozu, Krzysztof Kieślowski, Pedro Almodóvar, Charlie Chaplin (všechny celovečerní),
    Buster Keaton (filmy, které režíroval), Billy Wilder, Sidney Lumet (výběr), Clint Eastwood (všech 40),
    Michael Mann a Brian De Palma.
- Sight & Sound a nejlepší filmy desetiletí z plánu vypadly – žebříček Sight & Sound má remízy a přes 100 míst,
  „nejlepší filmy desetiletí“ nemají jeden uznávaný zdroj. Místo nich klasici světového i hollywoodského filmu.
- Ověřeno: `add-pack` na seedu po V4.4.2 (16 nových, podruhé nic), `node --test` (76 – nově platnost balíčku
  V4.4.3: AFI má 100 filmů se štítky #1–#100, 70 mezinárodních vítězů se zemí), webové testy v češtině, němčině,
  angličtině a ukrajinštině na 320–1280 px (štítky pořadí a zemí u filmů).

#### Rozhodnutí ve fázi 47c
- **Pořadí a země jako štítek filmu** – štítek už aplikace umí (Phase 1, Remake…), překládá se přes `terms`;
  žádná změna kódu ani databáze.
- **AFI 100 jako žánrový výběr** – nejde o studio ani sérii; dokončení se počítá jako u ostatních výběrů.
- **U plodných režisérů výběr** (Bergman od roku 1953, Lumet 18 z 44 filmů) – popis to říká („the essential“);
  u ostatních kompletní filmografie celovečerních filmů.

### Fáze 47d – kinematografie zemí a režiséři ✅ (18. 11. 2026) – **V4.4.4, konec doplňování**
- **Jen obsah** – bez migrace a beze změn Edge Functions. Balíček `v4.4.4-world-directors.json` (50 kolekcí,
  752 řádků, ~575 nových filmů → katalog **~4 000**):
  - **10 kinematografií zemí** jako žánrové výběry po desetiletích: Korean, Italian, French, Indian, Japanese
    (hraný film), British Cinema, Hong Kong Action, Spanish & Latin American, German a Nordic Cinema – každá
    15–23 filmů, záměrně mimo režiséry a výběry z dřívějška (Kurosawa, Fellini, anime, giallo…);
  - **40 režisérů** po desetiletích – Hollywood (Soderbergh, Spike Lee, Zemeckis, Ron Howard, Linklater,
    Shyamalan, Bay, Emmerich, Stone, Reiner, Mel Brooks, Rodriguez, Craven, Flanagan, Tony Scott, Bigelow),
    Británie a Irsko (Boyle, Ritchie, Gilliam, McDonagh), Evropa (Besson, von Trier, Haneke, Lanthimos),
    Mexiko (Cuarón, Iñárritu), Asie a Oceánie (Kore-eda, Zhang Yimou, Ang Lee, John Woo, Kiarostami, Waititi,
    Campion), další (Aronofsky, Sofia Coppola, Malick) a **čeští režiséři** pod původními názvy: Jiří Menzel,
    Věra Chytilová, Oldřich Lipský a Václav Vorlíček.
- Ověřeno: `add-pack` na seedu po V4.4.3 (50 nových, podruhé nic), `node --test` (77 – nově platnost balíčku
  V4.4.4), webové testy v češtině, němčině, angličtině a ukrajinštině na 320–1280 px.

#### Rozhodnutí ve fázi 47d
- **Země jako žánrové výběry, ne nové kategorie** – bez migrace; filtr podle země by potřeboval ~10 nových
  kategorií (a achievementů fanoušků), což by přehled spíš zahltilo. Jde doplnit později jednou migrací.
- **Herci vypadli** – kolekce herce by potřebovala nový typ kolekce (migrace, záložka, achievement); případně
  samostatná verze po V4.6.
- **Na záložce Directors je teď 87 kolekcí** – podnět pro V4.6 (výkon přehledu a hledání s ~420 kolekcemi
  a ~4 000 filmy).

#### Shrnutí V4.4.1–V4.4.4 (18. 11. 2026)
- Katalog **z ~2 440 na ~4 000 filmů**, 164 nových kolekcí (animáky, 73 režisérů, 58 sérií, velké
  seznamy AFI 100, Zlatá palma a mezinárodní Oscar, kinematografie zemí) – vše bez migrace, jen balíčky.
- Další na řadě: **V4.5 Wrapped**, pak **V4.6 optimalizace** na katalogu v konečné velikosti.

### Fáze 47e – Coming soon: hledání a filtr ✅ (18. 11. 2026) – **V4.4.5**
- **Stránka Coming soon** (`views/upcoming.js`, logika `js/soon-filter.js`):
  - **hledání** nad chystanými filmy – název, původní název, rok premiéry i název kolekce („cameron“ najde
    Avatar 4 a 5), bez diakritiky, „spiderman“ = „Spider-Man“; text je v adrese (`#/coming-soon?q=avatar`);
  - **filtr jako na přehledu** – záložky druhu kolekce (Series, Studios, Directors…) a žánry v barvách
    kategorií, s počty filmů; druh i žánr musí sedět na tutéž kolekci filmu; volba se pamatuje;
  - přihlášený má přepínač **★ Můj watchlist**; počet „12 z 40 filmů“; prázdný výsledek nabídne zrušit filtr.
- **Balíčky: `addFilms`** (`scripts/add-pack.mjs`) – `"update": { slug: { "addFilms": [ … ] } }` přidá filmy na
  konec kolekce, která už v seedu je (film se stejným názvem a rokem přeskočí); kolekce se pak naimportuje.
  Dřív šly přes balíček přidat jen celé nové kolekce.
- **Kontrola chystaných filmů po V4.4.x** – balíček `v4.4.5-coming-soon.json` (14 filmů do 14 kolekcí):
  Soderbergh – The Christophers, Guy Ritchie – In the Grey a Wife & Dog, Shyamalan – Remain (2027), Almodóvar –
  Bitter Christmas, Iñárritu – Digger, McDonagh – Wild Horse Nine, Flanagan a The Exorcist – Exorcist: Martyrs
  (2027), Kore-eda a Neon – Sheep in the Box, James Cameron – Avatar 4 a 5, Warner Bros. Animation – The Cat
  in the Hat, Jackass – Best and Last, Sonic – Sonic the Hedgehog 4 (2027). Avatar 4/5, Narnie, Spider-Verse,
  Shrek 5 a další už v katalogu byly.
- Ověřeno: `add-pack` s `addFilms` (14 kolekcí upraveno, podruhé nic), `node --test` (82 – nově
  `soon-filter.test.mjs` a `addFilms` v `add-pack.test.mjs`), webové testy stránky Coming soon v češtině,
  angličtině a němčině na 320–1280 px, světlý i tmavý režim, host i přihlášený.

#### Rozhodnutí ve fázi 47e
- **Filtr stejný jako na přehledu** – druh + žánr už lidé znají; film patří do filtru, když aspoň jedna jeho
  kolekce odpovídá obojímu najednou (jinak by Studio + Superhero ukázalo i Pixar kvůli jiné kolekci).
- **Text hledání v adrese, filtr v prohlížeči** – odkaz „#/coming-soon?q=marvel“ jde poslat; druh a žánr
  jsou osobní volba (jako na přehledu).
- **`addFilms` jen přidává** – odebrání filmu dál přes admin panel (zaznamená se do `seed_removals`).

### Fáze 47f – Optimalizace rozhraní a rozšíření admin týmu ✅ (24. 11. 2026) – **V4.4.6**
- **Detail filmu** (`views/film-detail.js`, logika `js/film-detail-data.js`) – plakát i název filmu jsou tlačítko
  (kolekce, Up next, hledání, watchlist, Coming soon); otevře okno (`<dialog>`) s větším plakátem a záběrem z filmu,
  přeloženým názvem i původním názvem, rokem a délkou, **popisem v jazyce aplikace** (`film_translations.overview`,
  jinak anglicky), **kolekcemi**, ve kterých film je (odkazy), tlačítkem **▶ Trailer** (YouTube) a odkazem na TMDB.
  Zavře ho ×, Esc, klik mimo okno i přechod na jinou stránku.
  - Trailer: klíč videa `films.trailer_key` – plní ho import a admin panel (`append_to_response=videos`, výběr
    `pickTrailer`: oficiální *Trailer* před *Teaser*, angličtina, nejnovější) a u starších filmů **při prvním
    otevření detailu** veřejná akce `tmdb?action=film-trailer&id=` (jen filmy z katalogu, výsledek se uloží; „TMDB
    trailer nemá“ se zkusí znovu po 30 dnech). Bez traileru tlačítko **Find trailer** – hledání na YouTube podle
    původního názvu a roku.
- **Český film česky** – `films.original_language`; `film_titles(lang)` vrací i **původní název** filmů natočených
  v daném jazyce, když TMDB nemá překlad názvu (*Básníci* – „Jak svět přichází o básníky“ místo „How the World Is
  Losing Poets“). Původní jazyk doplní akce `translate` (migrace jí pošle znovu filmy s neanglickým názvem).
- **Admin tým:**
  - **vlastník** (`profiles.is_owner`, jen v SQL) – jediný smí dávat a brát roli správce a měnit účty jiných
    správců (smazání, reset nicku); ostatní správci spravují obsah, běžné uživatele, požadavky a nahlášené seznamy.
    Hlídá to Edge Function `admin` (`canManageUser`), web jen schová tlačítka (`userPermissions`);
  - další správce = **samostatný účet jen pro správu** (`docs/setup.md` 7b), heslo hlavního účtu nikdo další nedostane;
  - **deník správců** (`admin_log`, záložka **Activity**) – úpravy a mazání kolekcí, požadavky, filmy ze sérií,
    uživatelé, odznaky, zakázaná slova, překlady, nahlášené seznamy; hledání a filtr podle správce;
  - **návod pro správce** `docs/admin-guide.md` (česky, odkaz *📖 Admin guide* v admin panelu) – záložky, typy kolekcí,
    editor, stavitel (osoba, dvojice, studio, klíčové slovo), časté úkoly a co dělá jen vlastník.
- **Import a balíčky:**
  - **hledání filmu bez ID** (`searchMovie`) – přednostně přesný název (i původní) s rokem, pak přesný název s rokem
    ±1; teprve když nic nesedí, první výsledek (a report ho vypíše jako *⚠ ke kontrole*). Dřív bral první výsledek
    hned, a tak *300* (2006) skončilo jako jiný film;
  - nová operace balíčku **`fix`** – doplní ID filmu v TMDB (`"tmdb"`), případně nový název (`"newTitle"`) ve všech
    kolekcích, kde film je, a ty kolekce znovu naimportuje (bez ID jen znovu naimportuje s lepším hledáním);
  - **`addFilms` na správné místo** – do své skupiny (`group`) a podle roku (`insertAfter`), ne na konec kolekce;
  - `add-pack.sh` volá import s `MMD_SKIP_SYNC=1` – seed se synchronizuje **jen jednou** (dřív druhá synchronizace
    v `import.sh` přepsala úpravy z balíčku u kolekcí vytvořených v aplikaci).
- **Balíček `v4.4.6-fixes.json`:** opravy 19 filmů (300, Hostel, The Raid, Millennium Actress, The Grey, Drunken Master
  II, GitS: Solid State Society, Tři veteráni s ověřeným ID; To Begin Again → *Begin the Beguine*; Don Camillo, Kes,
  Sing Sing, Hard Eight, Bernie, Hit Man, Bubble, To the Wonder, Boy and the World, Sisters znovu importem), **Bud
  Spencer** sólo (Charleston, Why Did You Pick On Me?, Bomber, Thieves and Robbers, Aladdin 1986), **Terence Hill**
  sólo (Man of the East – *Podivné dědictví*, A Genius, Two Friends, and an Idiot, March or Die, My Name Is Thomas),
  AI & Robots + Short Circuit 2 a Real Steel (*Ocelová pěst*), nová série **Short Circuit** (*Krátké spojení*, *Číslo 5
  žije*). Oprava českého názvu kolekce **Hřbitov zvířátek**.
- Ověřeno: migrace na lokálním PostgreSQL 16 (vlastník jen se správcem, cizí účet nezapíše do deníku, přímý zápis
  zakázaný, `film_titles('cs')` → „Jak svět přichází o básníky“), `node --test` (94 – nově `film-detail.test.mjs`,
  `admin-team.test.mjs`, `fix` a `insertAfter` v `add-pack.test.mjs`), balíček na seedu z 18. 11. (22 kolekcí
  opraveno, podruhé nic nového), webové testy detailu filmu v češtině, angličtině a němčině na 320–1280 px, světlý
  i tmavý režim, deník a role v Users jako vlastník i správce.

#### Rozhodnutí ve fázi 47f
- **Druhý správce na vlastním účtu, ne sdílený admin** – heslo hlavního účtu zná jen vlastník; deník ukáže, kdo co
  udělal, a odebrat roli jde jedním kliknutím.
- **Vlastník jen v SQL** – kdyby šel nastavit z webu, převzal by ho kdokoli se správcovským účtem.
- **Správce nemění jiné správce** – ani smazání, ani reset nicku; ochrana proti chybě i proti ukradenému účtu.
- **Deník zapisuje server i web** – akce přes Edge Function zapíše funkce, úpravy přímo v databázi (editor,
  odznaky, slova, překlady) web přes `admin_log_action` (jen správce). Selhání zápisu nikdy nezastaví samotnou úpravu.
- **Trailer odkazem na YouTube, ne přehrávačem v okně** – žádný cizí iframe a cookies na webu, žádná změna zásad
  ochrany soukromí; klíč se hledá líně, až když ho někdo chce (katalog má přes 4 000 filmů).
- **Detail jako okno, ne stránka** – nemění adresu ani pozici v dlouhé kolekci; plná stránka filmu může přijít později.
- **Opravy přes balíček, ne ručně v admin panelu** – stejná chyba byla ve více kolekcích (300 ve dvou, Millennium
  Actress ve dvou); `fix` je opraví najednou a seed zůstane zdrojem pravdy.
- **Fáze V4.5 a V4.6 beze změny** – V4.4.6 se vešla před ně jako další část V4.4 (47f).

### Fáze 47f.1 – Agenti ✅ (25. 11. 2026) – **V4.4.6.1**
- **Agenti** – správci se v rozhraní (Users, Settings, deník) jmenují *Agent* a mají nick `Agent_` + písmeno
  (`Agent_A` vlastník, `Agent_F`). V kódu a databázi zůstává `admin` / `is_admin`.
- **Vyhrazená slova** (`blocked_words.reserved`) – *admin, agent, moderator, mymoviediary, support, mod, mmd,
  staff, root, system, official, owner*: běžný uživatel je v nicku mít nesmí, agent ano. Urážky a vulgarity
  zůstávají zakázané všem. Kontrola `username_allowed(nick, staff)`; trigger bere `is_admin` z ukládaného řádku,
  takže `update … set username = 'Agent_F', is_admin = true` projde jedním příkazem, a přihlášený agent si nick
  změní i v Settings.
- Vyhrazená slova se **nekontrolují v textech seznamů** (`is_text_allowed`) – „Official MCU order“ projde,
  dřív ho blokovalo *official*.
- Admin panel → **Nicknames**: štítek 🛡 *Reserved*, filtr, přepínač **Reserve for agents / Block for everyone**,
  zaškrtávátko u nového slova; zápis do deníku (`reserve-word`, `unreserve-word`).
- Ověřeno: migrace 2× za sebou na lokálním PostgreSQL 16 (Bob nesmí *Agent_B* ani přepnout slovo, Alice-agent
  si nick *Agent_A* uloží sama, *Agent_Kurva* nesmí ani agent), `node --test` (94), záložka Nicknames na 360 a 1280 px.

#### Rozhodnutí ve fázi 47f.1
- **Podtržítko bylo povolené vždy** – *Admin_F* neprošel kvůli slovu *admin* (ochrana proti vydávání se za tým),
  ne kvůli `_`. Podtržítko a pomlčka se jen vynechávají při porovnání se zakázanými slovy (`F_u_c_k` = *fuck*).
- **„agent“ je vyhrazené** (`contains`) – jinak by si kdokoli mohl dát *Agent_Z*. Zablokuje i *AgentSmith*;
  kdyby to vadilo, jde přepnout na *Whole nickname* nebo smazat.
- **Vlastník se jmenuje taky agent** (`Agent_A`) – 👑 *Owner* v Users stačí, navenek je tým jednotný.

### Fáze 47f.2 – E-maily v jazyce uživatele ✅ (24. 12. 2026) – **V4.4.6.2**
- **Jazyk u účtu** (`user_metadata.lang`) – uloží ho registrace (`signUp`), změna jazyka v Settings a u starších
  účtů bez jazyka první otevření webu po přihlášení (`web/js/account-language.js`). Ukládá se skutečně použitý jazyk
  (*Podle prohlížeče* → třeba `cs`).
- **Šablony** v `supabase/templates/` (potvrzení registrace, obnova hesla, změna e-mailu): nahoře texty v pěti
  jazycích, dole jeden společný vzhled; chybějící nebo neznámý jazyk = angličtina. **Předměty** ve stejných jazycích
  v souborech `*.subject.txt`. Do Supabase se vkládají ručně.
- **Zásady ochrany soukromí** – doplněno, že se jazyk ukládá k účtu.
- **Testy** běží vždy s anglickým prohlížečem (na českých Windows jich dřív 7 neprošlo).
- Ověřeno: `node --test` (138), ukládání jazyka v prohlížeči s podvrženou Supabase, náhledy všech 15 e-mailů na
  320 a 640 px. Skutečné odeslání ze Supabase ověřuje vlastník po vložení šablon.

#### Rozhodnutí ve fázi 47f.2
- **Starší účty si jazyk doplní samy** (plán: angličtina do změny v Settings) – jinak by oprava pomohla skoro jen
  novým účtům. Už uložený jazyk se tím nepřepíše, na jiném zařízení může být web v jiném jazyce.
- **Jazyk se po změně ukládá až po novém načtení stránky** (značka v prohlížeči) – stránka se po změně hned načítá
  znovu a požadavek by se mohl přerušit. Při chybě se to zkusí při dalším otevření.
- **Předmět má podmínky jako tělo** (Supabase ho zpracuje stejnou šablonou), dvojjazyčný být nemusí.
  Celý zápis smí mít **nejvýš 255 znaků** (limit Supabase), proto zkrácený kód a kratší německé předměty.
- **Šablony zůstaly v `supabase/templates/`** (plán psal `supabase/email-templates/`) – složka už existovala.
- **Texty jako proměnné nad jedním vzhledem**, ne pět kopií celého HTML – vzhled se mění na jednom místě.

### Fáze 47f.3 – Změna e-mailu ✅ (24. 12. 2026) – **V4.4.6.3**
- **Settings → Change email** (`web/js/views/email-change.js`): nová adresa + současné heslo (a CAPTCHA). Změna platí
  až po otevření odkazu z nové schránky, do té doby karta ukazuje, že se čeká; potvrzení na jiném zařízení si karta zjistí.
- **Účet jen z Googlu** má dva kroky: vysvětlení a pak nová adresa s prvním heslem. Přihlášení přes Google zůstane.
- **Oznámení na starou adresu** (`email-changed.html`, *Email address changed* v Supabase) v pěti jazycích.
- **Návrat z odkazu** (`?email-changed=1`) má vlastní hlášky – dřív by uživatele přivítal jako po registraci.
- Ověřeno: `node --test` (158), celý postup v prohlížeči s podvrženou Supabase (heslo, Google, obsazená adresa, špatné
  heslo, prošlý odkaz, potvrzení jinde), 320 a 1280 px, světlý i tmavý režim. Skutečné e-maily ověřuje vlastník.

#### Rozhodnutí ve fázi 47f.3
- **Potvrzuje jen nová schránka** (rozhodl vlastník) – kdo e-mail mění, do staré schránky se často už nedostane.
  Slabší ochrana proti krádeži přihlášeného účtu, proto aspoň oznámení na starou adresu.
- **Heslo se u Googlu nechce při registraci**, ale až při změně e-mailu – jinak by přihlášení přes Google ztratilo smysl.
- **Google se neodpojuje** – Supabase nechá obě přihlášení. Naopak účet s e-mailem připojí Google sám, když se
  uživatel přihlásí Googlem se stejnou adresou.
- **Oznámení neuvádí novou adresu** – do staré schránky může vidět i někdo cizí.

### Fáze 48 – Stránka filmu ✅ (24. 12. 2026) – **V4.5**
- **Stránka `#/film/<číslo TMDB>`** (`web/js/views/film.js`, logika `web/js/film-page-data.js`): záběr, plakát, název
  přeložený i původní, rok, délka, země, žánry, režie, trailer, watchlist, přidání do seznamu, popis, herci
  (8, *Zobrazit vše* až 30), štáb a kolekce. Jde otevřít i bez přihlášení a poslat odkazem.
- **Můj film:** všechna zhlédnutí s daty – přidat dnešek nebo jiné datum, opravit, smazat jedno konkrétní; „Viděno dřív“
  jde doplnit o datum; hodnocení a průměr MMD.
- **Údaje z TMDB** v nové tabulce `film_details`; stáhne je Edge Function `tmdb` (akce `film-details`) při prvním otevření.
- **Odkazy:** hledání, statistiky a porovnání vedou na stránku; rychlé okno má tlačítko *Celá stránka*. Režisér nebo
  herec s vlastní kolekcí je odkaz na ni. Film mimo katalog → odkaz na požadavky.
- **Web funguje i před migrací** – chybí jen herci, štáb, žánry a země.
- Ověřeno: `node --test` (172), celý postup v prohlížeči s podvrženou Supabase (zápis, oprava a smazání zhlédnutí,
  hodnocení, chyba ukládání, bez přihlášení, chystaný film, film mimo katalog), 320–1280 px, světlý i tmavý režim.

#### Rozhodnutí ve fázi 48
- **Jeden záznam na film, ne tabulky osob a rolí** (schválil vlastník) – stránky herců v plánu nejsou a čísla osob
  a studií z TMDB jsou uložená, takže na nich postaví automatické řazení ve V4.6.
- **Neukládat vůbec a ptát se TMDB pokaždé** zavrženo – stránka by byla pomalejší a závislá na výpadcích TMDB.
- **Kolekce osoby se pozná podle jména** (bez diakritiky, série a cesty ne); podle čísla osoby až ve V4.6.
- **Datum zhlédnutí nesmí být v budoucnosti**, zpětné se počítá do statistik podle zadaného dne.
- **Zaniklé země mají vlastní texty** – prohlížeč by Sovětský svaz ukázal jako Rusko a Československo nezná.
- **Edge Function má poprvé test** – spouští se skutečný soubor s podvrženou databází a TMDB.

### Fáze 49 – Samostatné filmy a automatické řazení ✅ (24. 12. 2026) – **V4.6**
- **Automatické řazení** (Edge Function `admin`, `fileNewFilms`): nový film se porovná se zdroji kolekcí. Režisér → film se
  přidá rovnou, do správné dekády; herec (prvních pět v titulcích) a studio → návrh v admin panelu (*New movies for your
  collections*). U každého zdroje jde v editoru přepnout přidávat / jen navrhovat.
- **MCU** je série, ale má zdroj Marvel Studios v režimu *přidávat rovnou* (přání vlastníka). Zdroj jde přidat každé
  kolekci kromě cest.
- **Propojení s TMDB** tlačítkem v admin panelu: osoba nebo studio se pozná podle filmů, které v kolekci jsou.
- **Fronta** `films.filed_at`: požadavky, admin panel a nové díly sérií se zařadí hned, filmy z balíčků při otevření
  admin panelu.
- **Typ Actors** – záložka, odznak 🎭, achievement **Starstruck** (1 / 3 / 5, počítá se do XP na webu i v databázi),
  stavitel ho u osoby s rolí *Acting* předvyplní a kolekci rovnou propojí.
- **Filmy bez kolekce** jsou nově i v Coming soon a v tipu z watchlistu (*Co dneska?*).
- Ověřeno: `node --test` (188), všech 45 migrací v lokálním Postgresu (PGlite) včetně opakovaného spuštění té nové, typy
  funkce proti skutečné knihovně Supabase, admin panel a přehled v prohlížeči s podvrženou Supabase (320 a 1280 px).

#### Rozhodnutí ve fázi 49
- **Zdroje v samostatné tabulce, ne ve sloupcích u kolekce** (schválil vlastník, odchylka od plánu) – kolekce může mít víc
  osob i studií (Joel & Ethan Coen, Marvel, DC).
- **Propojení tlačítkem místo skriptu** (odchylka od plánu) – bez klíče a příkazové řádky. Osoba se nehledá podle jména,
  ale bere se z titulků filmů v kolekci, takže se nespletou jmenovci.
- **Starší filmy z katalogu se jen navrhují**, i u režisérů – některé můžou v kolekci chybět schválně. Filmy z kolekce
  odebrané se nenavrhnou. U studií se starší filmy neprocházejí (TMDB jich má tisíce).
- **Zahozený návrh platí napořád**, i když se kolekce přepne na přidávání rovnou.
- **Dokončená kolekce se přidáním vydaného filmu zase otevře** (odznak a část XP se vrátí po zhlédnutí) – stejně jako dřív
  při ručním přidání; „dokončeno“ má znamenat všechny filmy.
- **Editor kolekce** nespadne, když film mezitím přidalo automatické řazení (`admin_save_collection`, `on conflict`).

### Fáze 50 – Lepší hledání ✅ (24. 12. 2026) – **V4.7**
- **Překlepy** (`similarNames` ve `web/js/search.js`): když žádný název nesedí celými slovy, nabídne se *Možná jsi
  myslel…*. Slovo od 4 písmen smí mít jeden překlep, od 8 dva; prohozená písmena jsou jeden překlep, čísla musí sedět přesně.
- **Popisy** (`search_descriptions`, migrace `20261226100000_description_search.sql`): oddíl *Nalezeno v popisu* s úryvkem,
  dotaz odejde 350 ms po dopsání, nejvýš 20 filmů bez těch, které našel název.
- **Krátká slova** (do 3 písmen) se hledají jen od začátku slov – i v admin panelu a v Coming soon. „ice“ dřív našlo
  113 filmů, z toho 106 uprostřed slova.
- Ověřeno: `node --test` (194), hledání nad skutečným katalogem (4 252 filmů), migrace v lokálním Postgresu (PGlite) se
  skutečnými anglickými a českými popisy, stránka v prohlížeči s podvrženou Supabase (320, 768 a 1280 px).

#### Rozhodnutí ve fázi 50
- **Vzdálenost úprav místo trigramů** – u krátkých slov je přesnější (*kmort* → *Kmotr*) a zvládne prohozená písmena.
- **Čeština a ukrajinština se zkracováním slov** (odchylka od plánu, který skloňování vzdal): delším slovům dotazu se
  usekne koncovka. „umělá inteligence“ tak najde 11 filmů místo 0. Cena: občas film, který tam nepatří; „pes“ pořád nenajde „psa“.
- **Němčina a španělština** mají skloňování vestavěné v PostgreSQL (plán s ním nepočítal).
- **Bez rozšíření `unaccent`** – diakritiku odstraní vestavěné `normalize()`, stejně jako web.
- **Dotazy jsou ve funkci předem v proměnných** – složené uvnitř spojení tabulek obcházely index (1,4 s místo 25 ms).
- **„man“ už nenajde *Batmana*** (schválil vlastník) – až od čtyř písmen.
- **Hledání podle herců odloženo** – údaje o hercích má jen část katalogu (filmy, jejichž stránku někdo otevřel).

### Fáze 51 – Favorites a Naskoč zpět ✅ (24. 12. 2026) – **V4.8**
- **Oblíbené** (`web/js/favorites.js`, `web/js/views/favorites.js`): ♡ / ♥ na stránce filmu, v okně s detailem a na
  stránce kolekce; u názvu oblíbeného filmu v řádku malé ♥. Stránka `#/favorites` (záložka v profilu), stejný obsah na
  veřejném profilu a u přítele, společné oblíbené v porovnání.
- **Naskoč zpět** (`web/js/jump-back.js`, `web/js/views/jump-back.js`): řada pod „Co dneska?“, nejvýš tři filmy, bodování
  přesně podle plánu. Bez vhodného filmu se neukáže.
- **Migrace** `20261227100000_favorites.sql`: tabulky `film_favorites`, `collection_favorites`, `jump_back_hidden`
  a funkce `user_favorites`.
- Ověřeno: `node --test` (206), migrace a přístupová práva v lokálním Postgresu (PGlite), stránky v prohlížeči
  s podvrženou Supabase (320, 768 a 1280 px).

#### Rozhodnutí ve fázi 51
- **Dvě tabulky, ne jedna společná** (schválil vlastník) – jednodušší pravidla, žádné napůl prázdné řádky.
- **♡ není v řádku kolekce** (odchylka od plánu, schválil vlastník) – páté tlačítko by se na telefon nevešlo.
- **♡ jde dát i neviděnému a chystanému filmu** (přání vlastníka) – „na tenhle se fakt těším“.
- **Oblíbené nedávají XP** – jinak by se na ně klikalo kvůli bodům.
- **Cizí oblíbené jen přes funkci**, ne přes pravidla tabulek – stejně jako zhlédnutí v `public_profile`.
- **Každý film losuje sám za sebe** (semínko = den + uživatel + film), takže „Teď ne“ vymění jen jeden film.
- **Na začátku bude řada skoro prázdná** – hranice 11 bodů se kvůli tomu nesnižovala, jinak by se nabízely nedávno
  viděné filmy.
- **Zásady soukromí** doplněné o oblíbené a opravené: přátelé vidí deník i u soukromého profilu (platí od V3.4.1).

### Fáze 52 – Vzhledy ✅ (24. 12. 2026) – **V4.9**
- **Tři nové vzhledy** v `web/css/themes.css`, vrstva nad `style.css` (`data-style`), každý světlý i tmavý:
  - **Simple** – bílá, černá, systémové písmo, žádné stíny ani ozdoby.
  - **Theater** – sametová hlavička s lemem, opona po stranách (od 1240 px), zlaté žárovky a drobné texty, hvězdy na
    pozadí: v tmavém zlaté a krémové, ve světlém „tmavé hvězdy“ v barvách tmavé verze (nápad vlastníka).
  - **Party** – šest střídajících se barev, nakřivo nalepené štítky, tlačítka a karty, padající konfety.
- **Písma** Oswald (Theater) a Nunito (Party), latinka, latin-ext i cyrilice; stáhnou se jen se zapnutým vzhledem.
- **Výchozí režim je tmavý** (`DEFAULT_SETTINGS.mode`, stejně i skript v `<head>` tří HTML stránek).
- Ověřeno: `node --test`; v prohlížeči s podvrženou Supabase měřený kontrast a šířka šesti obrazovek ve všech
  10 kombinacích (320 a 1280 px), hlavička na 320 px v pěti jazycích.

#### Rozhodnutí ve fázi 52
- **Samostatný soubor `themes.css`** – vzhledy se budou ladit podle zpětné vazby, základ zůstane beze změny.
- **Proměnné vzhledů v `:where()`** – mají stejnou váhu jako výchozí barvy, takže pevná barva z nastavení vždy vyhraje.
- **Hlavní tlačítko má vlastní proměnné** (`--btn`) – v tmavém Theateru je zvýrazněný text zlatý, tlačítko červené.
- **Mosaz je skutečná barva**, ne „žádná změna“ – jinak by v Theateru byla červená.
- **Náklony přes `rotate`, ne `transform`** – nehádají se s posuny při najetí. V dlouhém seznamu filmů se naklání jen
  plakát, řádky zůstávají rovné, aby šly číst.
- **Omezené animace** zastaví konfety i blikání hvězd, ozdoby zůstanou stát.
- **Opravy čitelnosti i ve starých vzhledech:** tmavší mosaz, zelená a šedá ve světlém režimu, drobné texty v barvě
  kolekce se ve světlém režimu ztmavují.
- **Tlačítko Nainstalovat je na telefonu jen šipka** – hlavička se teď vejde i na 320 px.

#### Doplněk V4.9.1 – víc barev a vlastní barva ✅ (24. 12. 2026)
- **Šest nových pevných barev** (žlutá, oranžová, červená, tyrkysová, limetková, stříbrná) a **vlastní barva**: paleta
  prohlížeče nebo kód `#rrggbb`, web se přebarvuje hned při výběru.
- **Vlastní barva se upraví jen tam, kde by nešla číst** (`readableAccent`): ve světlém režimu ztmaví, v tmavém
  zesvětlí, dokud nemá kontrast 4,5 : 1 na pozadích aktuálního vzhledu. Uložená zůstane ta, kterou uživatel vybral.
- **Upravená barva je i v `localStorage["mmd-accent"]`**, aby ji skript v `<head>` použil hned a stránka neproblikla.
- **Jen v prohlížeči**, jako zbytek vzhledu – každé zařízení může mít svoji barvu, databáze se nemění.
- **Karty v přehledu si nechávají barvu své kolekce**, jinak by splynuly. Kino a Párty si nechávají své ozdoby.
- Opravený zastaralý text u volby jazyka (názvy filmů se překládají už od V4.2.2).

### Fáze 53 – Obnova dat z TMDB ✅ (24. 12. 2026) – **V4.10**
- **Automatická obnova** uložených údajů: název, popis, plakát, délka, premiéra, trailer, překlady i obsazení. Film je na
  řadě 40 dní od poslední obnovy, chystaný po 7 dnech. Migrace `20261228100000_tmdb_refresh.sql`, akce `refresh`
  funkce `tmdb`, jeden dotaz na film.
- **Obnovují se i filmy mimo katalog** v požadavcích a v nabídkách nových dílů (název, premiéra, plakát).
- **Admin panel:** stáří nejstarších údajů, poslední obnova, tlačítko *Refresh now* a filmy, které z TMDB zmizely.
- Oprava: filtr typů kolekcí na telefonu roztahoval admin panel přes okraj displeje.
- Ověřeno: `node --test`; migrace v místní databázi (výběr filmů, oprávnění, opakované spuštění; `pg_cron` a `pg_net`
  nahrazené), admin panel v prohlížeči s podvrženou Supabase na 320 a 1280 px.

#### Rozhodnutí ve fázi 53
- **Plánovač je v databázi, ne na GitHubu.** GitHub vypne plánované úlohy po 60 dnech bez commitu, ať běží jakkoli často;
  obnova by se tak zastavila přesně ve chvíli, kdy na projekt nikdo nesahá.
- **40 dní** (rozhodl vlastník, původní návrh byl asi 80) – do limitu 6 měsíců zbývá víc než 4 měsíce rezervy.
- **Akce je veřejná a bez klíče.** Co je na řadě, určuje databáze, takže opakované volání nic navíc neudělá
  a v migraci nemusí být žádné tajemství.
- **20 filmů na jedno volání** kvůli limitu procesoru Edge Function; to je až 480 filmů denně, běžně stačí kolem 110.
- **Film, který z TMDB zmizel, se nemaže** – lidé ho můžou mít v deníku. Rozhodne správce.
- **Pojistka:** když jsou údaje starší než 45 dní, obnoví jednu dávku i otevřený admin panel.

### Fáze 54 – Optimalizace před seriály ✅ (24. 12. 2026) – **V4.11**
- **Katalog v prohlížeči** (`web/js/catalog-store.js`, IndexedDB v `web/js/catalog-db.js`): kolekce, filmy, kategorie
  a názvy v jazyce aplikace. Ukáže se hned, na pozadí se stáhnou jen změny a projeví se na další obrazovce.
- **Funkce `catalog_sync`** (migrace `20261229100000_catalog_sync.sql`) porovná otisky 99 dílů katalogu a vrátí jen ty,
  které se liší. Do spuštění migrace web používá původní dotazy.
- **Soubory webu z mezipaměti** (`web/sw.js`): při otevření se ověří jen stránka. Nasazení do ní i do service workeru
  vloží číslo sestavení; když se liší, soubory jdou ze sítě a nová verze se ukáže hned při prvním načtení.
- **Rychlejší start a vykreslení:** řádky filmů mimo obrazovku se dopočítají až při posouvání (`content-visibility`),
  formátování dat se připraví až při použití, úložiště se čte ještě před startem aplikace.
- **Oprava:** service worker se registroval až po načtení všech obrázků; s pomalými plakáty to trvalo i přes 15 s.
  Teď čeká nejvýš 5 s.
- **Naměřeno** (místní server, přihlášený uživatel, česky, procesor 4× zpomalený, medián): přehled 2,8 → 2,2 s, kolekce
  Marvel 2,3 → 2,0 s, data při otevření 481 → 3 kB, požadavky na soubory webu 49 → 2. Odhad 1,5 s z návrhu nevyšel:
  zbytek je spouštění a kreslení stránky, ne stahování.
- Ověřeno: `node --test`; migrace v místní databázi (4 252 filmů, 8 druhů změn); v prohlížeči shoda všech dat s původními
  dotazy (cs, en), přechod V4.10 → V4.11 → další verze, soubory webu bez sítě, web bez migrace, 5 vzhledů na 320 a 1280 px.

#### Rozhodnutí ve fázi 54
- **Otisky místo časů změn.** Obnova z TMDB mění `updated_at` každou hodinu, i když se údaje nezměnily; otisk pozná jen
  skutečnou změnu, a navíc i smazání a ruční úpravu v SQL Editoru. Nejsou potřeba triggery ani nové sloupce.
- **Změna rozhodnutí z V3.1.5** (soubory ze sítě jako první): tehdy mezipaměť ukazovala po vydání starou verzi. Kontrola
  čísla sestavení tomu brání a ušetří desítky dotazů při každém otevření.
- **Jen veřejný katalog.** Zhlédnutí, hodnocení a seznamy se v prohlížeči neukládají.
- **Po úpravě v admin panelu** se uložený katalog nepoužije, dokud se nestáhnou změny; editor kolekce čte vždy databázi.
- **Hláška o nové verzi se vrátila** jen pro stránku, která zůstala otevřená ve starší verzi.
- **Import se nezrychloval** – uživatele nezdržuje.

### Fáze 55a – Vánoce, romantika a dramata ✅ (25. 12. 2026) – **V4.12.1**
- **Balíček** `supabase/packs/v4.12.1-christmas-romance-drama.json`: 330 různých filmů, z toho 189 nových v katalogu
  (4 266 → 4 455). Nové kolekce Timeless Romance, Modern Love Stories, Tearjerkers, Dramas of the 90s & 2000s,
  Modern Dramas, Indie Gems, Indie Horror, Video Game Movies a série Jack Reacher.
- **Rozšířené kolekce:** Christmas Movies (17 → 61), Rom-coms (16 → 37), po jednom až dvou filmech Cult Classics,
  Coming of Age, Animation for Grown-ups a Czech Animation.
- **Kategorie Romance** 💕 (migrace `20261230100000_category_romance.sql`).
- Ověřeno: `node --test` (254), balíček na skutečném seedu (podruhé nic), porovnání se živým katalogem (žádný film v kolekci dvakrát).

#### Rozhodnutí ve fázi 55a
- **Číslo TMDB u každého filmu.** Dohledaná přes Wikidata a u nových filmů zkontrolovaná podle režiséra; import tak
  nemůže chytit jmenovce (Ghost, Lion, The Father…).
- **Vlastní kategorie Romance**, i když stojí migraci: pod Drama by se romantické filmy ztratily.

### Fáze 55b – Hromadné doplnění katalogu ✅ (25. 12. 2026) – **V4.12.2**
- **Na pozadí:** `pg_cron` každých 10 minut zavolá akci `fill` funkce `tmdb`, ta uloží 20 filmů i s překlady a obsazením.
  Ze 4 455 na 12 000 to trvá asi 2,5 dne. Na cíli se doplňování samo zastaví, spouští a pozastavuje ho agent v admin panelu.
- **Pořadí:** chystané filmy (nejočekávanější na dva roky dopředu, zvlášť české) → české (nejvýš 800) a slovenské (nejvýš 200)
  → světové podle počtu hodnocení na TMDB, z toho nejvýš 2 000 do roku 1999.
- **Co se přeskočí:** kratší než hodina, bez plakátu, erotika, zrušené a jen údajné filmy.
- **Kolekce:** film se zařadí jen tam, kde je režim „přidávat rovnou“ (režiséři, MCU).
- **Coming soon:** po doběhnutí se jednou týdně doplní nově oznámené filmy.
- **Vyřazení:** film jde v admin panelu odebrat a znovu se nepřidá. Nejde to, když je v kolekci nebo ho má někdo v deníku,
  hodnocení, oblíbených, watchlistu či seznamu.
- Ověřeno: `node --test` (262), migrace dvakrát v místní databázi, admin panel v prohlížeči na 320 a 1280 px. Skutečné
  stahování z TMDB ověří až nasazení.

#### Rozhodnutí ve fázi 55b
- **Cíl 12 000, strop 16 000** (vlastník; po spuštění si v panelu nastavil 16 000). **Strop platí jen pro tohle jednorázové
  doplnění** – katalog smí růst dál. Týdenní chystané filmy proto pokračují i nad ním (migrace
  `20261231110000_catalog_fill_upcoming.sql`, první verze je na 16 000 zastavovala); požadavky, admin panel a balíčky
  omezené nebyly. Hodinová obnova z V4.10 zvládne po 40 dnech asi 19 000 filmů.
- **Návrhy studií se u doplněných filmů nevytvářejí** – jen Warner Bros. by jich měl přes 400. Projdou se ve V4.12.3.
- **Zařazuje databáze, ne Edge Function** (`catalog_fill_place`): kratší výpočet ve funkci a celé zařazení najednou.
- **Veřejná akce bez klíče**, stejně jako `refresh`: co se smí dělat, určuje databáze a mezi dávkami musí uběhnout 5 minut.
- **Premiéry 2027 zkontrolované na internetu:** velké tituly už v katalogu byly, zbytek má doplnit hledání chystaných filmů.

## Drobnosti k dořešení
- Prohlížeč může do pole *Nový e-mail* v Settings sám doplnit přezdívku, kterou se uživatel přihlašuje; pole má zůstat
  prázdné (24. 12. 2026, nespěchá).
- Nausicaä se v TMDB může zobrazovat pod starým americkým názvem *Warriors of the Wind* – případně doplnit možnost přepsat zobrazovaný název (admin panel).
- GitHub vypne plánované workflow (keep-alive) ve veřejném repozitáři po 60 dnech bez aktivity v repozitáři – přijde e-mail, zapne se jedním kliknutím.
