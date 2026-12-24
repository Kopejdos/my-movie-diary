# Zprovoznění projektu

Návod, jak projekt rozjet od nuly (nový počítač, nový Supabase projekt…).
Doplňuje se s každou fází.

## 1. Git a repozitář

Identita pro commity (jednou na počítač):
```bash
git config --global user.name "Adam Kopecký"
git config --global user.email "166435910+Kopejdos@users.noreply.github.com"
```

Klonování (cesta bez diakritiky a mezer):
```bash
cd /c/Users/adisk/Documents/MyProjects
git clone https://github.com/Kopejdos/my-movie-diary.git
cd my-movie-diary
```

Běžná práce:
```bash
git pull                         # stáhnout změny (na začátku práce)
git status                       # co se změnilo
git add .                        # připravit všechny změny
git commit -m "Popis změny"      # uložit změny lokálně
git push                         # nahrát na GitHub
```

Označení dokončené fáze:
```bash
git tag faze-1
git push --tags
```

## 2. GitHub Pages

1. Repozitář → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Po každém pushi, který změní `web/`, se spustí workflow **Deploy to GitHub Pages** (záložka **Actions**).
3. Ruční spuštění: **Actions → Deploy to GitHub Pages → Run workflow**.
4. Web: https://kopejdos.github.io/my-movie-diary/

## 3. Supabase

Nový projekt (supabase.com, přihlášení přes GitHub):
- plán **Free**, region **Europe**
- heslo k databázi vygenerovat a uložit do správce hesel
- Security: **Enable Data API** ✅, **Automatically expose new tables** ❌, **Enable automatic RLS** ✅

Po vytvoření: **Project Settings → API Keys** – Project URL a publishable key patří do `web/js/config.js`.
Secret key se nikam nekopíruje.

Struktura databáze: každý SQL skript z `supabase/migrations/` se spustí **jednou**, postupně
podle čísla v názvu: **SQL Editor → New query → vložit obsah → Run**. Propojení Supabase
s GitHubem (automatické migrace) se nezapíná.

## 4. TMDB

1. Účet na themoviedb.org → **Settings → API → Create** → Developer, personal use, type of use: Website.
2. **API Read Access Token** (dlouhý, začíná `eyJ`) uložit v Supabase:
   **Edge Functions → Secrets** → název `TMDB_READ_TOKEN`.
3. Token nikdy nepatří do repozitáře ani do kódu webu.

## 5. Edge Function a import filmů

1. Správcovský klíč: `openssl rand -hex 24` (Git Bash) → Supabase **Edge Functions → Secrets**
   → `MMD_ADMIN_KEY`. Uložit i do správce hesel.
2. **Edge Functions → Deploy a new function → Via Editor**, název `tmdb`, obsah
   `supabase/functions/tmdb/index.ts` → **Deploy**.
3. V nastavení funkce **vypnout Verify JWT**.
4. Import (Git Bash, ve složce repozitáře) – skript se zeptá na klíč (zadává se skrytě):
   ```bash
   ./scripts/import.sh mad-max              # jedna kolekce
   ./scripts/import.sh saw scream halloween # víc kolekcí
   ./scripts/import.sh --all                # všechny – chce potvrzení
   ```
   Reporty se uloží do `import-reports/<slug>.json`.
   Před importem skript sám spustí **`./scripts/sync-seed.sh`** (V3.5.2) – doplní do `supabase/seed/universes.json`
   filmy, které admin přijal z požadavků (i celé kolekce vytvořené ze série). Změněný seed zkontrolovat
   (`git diff`) a commitnout. Samotnou synchronizaci bez importu: `./scripts/sync-seed.sh`.
5. V reportu zkontrolovat `warnings` (jiný název / rok) a `notFound`. Chystané filmy (V3.3) jsou v `comingSoon`,
   zrušené v `skipped`. V den premiéry se chystaný film přepne na běžný sám (V3.3.1); import po premiéře jen
   doplní délku a plakát z TMDB.
   Chybnou shodu opravit
   doplněním `"tmdb": <id>` k filmu v seedu a import pustit znovu, nebo ji opravit v admin panelu.

**Nová verze funkce `tmdb` musí být nasazená před importem**, jinak import poběží se starou verzí.

Po změně kódu funkce: v dashboardu otevřít funkci → Code → vložit nový obsah → Deploy.

## 6. Přihlašování (Supabase → Authentication)

1. **URL Configuration:** Site URL `https://kopejdos.github.io/my-movie-diary/`, stejná adresa i v Redirect URLs.
2. **Sign In / Providers → Email:** vypnout **Confirm email**.
3. **Přihlášení nickem:** Edge Function `login` (Deploy a new function → Via Editor, obsah
   `supabase/functions/login/index.ts`) a u ní **vypnout Verify JWT**.
4. **Google:**
   1. Google Cloud Console → nový projekt → **Google Auth Platform → Get started**
      (app name, support e-mail, Audience: External).
   2. **Clients → Create client:** Web application; origin `https://kopejdos.github.io`;
      redirect `https://vvnexfdnfvwbwluazwoo.supabase.co/auth/v1/callback` (pozor na mezery při kopírování).
      Client secret se zobrazí jen jednou – hned uložit.
   3. **Branding:** home page `https://kopejdos.github.io/my-movie-diary/`,
      privacy policy `https://kopejdos.github.io/my-movie-diary/privacy.html`,
      terms of service `https://kopejdos.github.io/my-movie-diary/terms.html` (od V2.2); logo nenahrávat.
   4. **Audience → Publish app.**
   5. Supabase → **Sign In / Providers → Google:** zapnout, vložit Client ID a Client secret.

### 6b. E-maily – vlastní SMTP a šablony (V2.4)

**Odesílání přes Gmail aplikace** (`mymoviediary.support@gmail.com`):
1. Google účet aplikace → **Zabezpečení → Dvoufázové ověření** zapnout (telefon).
2. myaccount.google.com/apppasswords → název `Supabase` → **Vytvořit** → 16 znaků uložit do správce hesel
   (do chatu ani do repozitáře nepatří). Google je ukáže jen jednou.
3. Supabase → **Authentication → Emails → SMTP Settings**: sender `mymoviediary.support@gmail.com`, name
   `My Movie Diary`, host `smtp.gmail.com`, port `465`, username = ta adresa, password = heslo aplikace **bez mezer**
   → **Enable custom SMTP** → Save. Limit odesílání se tím zvedne na 30 mailů / hod (Rate Limits).
4. **Sign In / Providers → Email:** zapnout **Confirm email**.
5. Upozornění „designed for sending personal email“ u hostu je v pořádku – pro malý počet uživatelů stačí;
   při problémech s doručováním vlastní doména + Resend.

**Šablony** (`supabase/templates/`) → Supabase → **Authentication → Emails → Templates**:

| Šablona v Supabase | Message body | Subject |
|---|---|---|
| Confirm signup | `confirm-signup.html` | `confirm-signup.subject.txt` |
| Reset password | `reset-password.html` | `reset-password.subject.txt` |
| Change email address | `change-email.html` | `change-email.subject.txt` |
| Email address changed (bezpečnostní oznámení, V4.4.6.3) | `email-changed.html` | `email-changed.subject.txt` |

U každé: do **Subject** vložit celý řádek ze souboru `.subject.txt`, do **Message body** celý obsah souboru `.html`
→ Save. Předmět smí mít nejvýš 255 znaků i s kódem (limit Supabase, hlídá ho test). Od V4.4.6.2 jsou v obou texty v pěti jazycích a vybere se podle jazyka uloženého u účtu (`.Data.lang`,
jinak angličtina) – náhled v Supabase proto může ukazovat i kód šablony, rozhoduje skutečný e-mail. Proměnné `{{ .ConfirmationURL }}`,
`{{ .Data.username }}`, `{{ .Email }}`, `{{ .NewEmail }}`, `{{ .OldEmail }}` doplní Supabase.

**Změna e-mailu (V4.4.6.3):**
- **Sign In / Providers → Email → Secure email change** vypnout – změnu potvrzuje jen nová schránka.
- Oznámení **Email address changed** zapnout – přijde na starou adresu, že se e-mail změnil.

**Hesla (V2.5):**
- **Sign In / Providers → Email:** *Minimum password length* `8`, *Password requirements* **Letters and digits**
  (stejné pravidlo kontroluje web).
- **URL Configuration → Redirect URLs:** přidat `https://kopejdos.github.io/my-movie-diary/**` – odkaz pro obnovu
  hesla vede na `…/?reset=1` (bez téhle položky obnova funguje taky, jen v jiném prohlížeči by se ukázala obecnější hláška).

### 6c. CAPTCHA – Cloudflare Turnstile (V2.6)

**Pořadí je důležité** – kdyby se CAPTCHA zapnula v Supabase dřív, než web posílá tokeny, nikdo se nepřihlásí.

1. **Cloudflare:** účet zdarma na dash.cloudflare.com → **Turnstile → Add widget**: název `My Movie Diary`,
   hostname `kopejdos.github.io` (pro testy na počítači případně i `localhost`), Widget mode **Managed**,
   pre-clearance **No** → Create. Zobrazí se **Site key** (veřejný) a **Secret key** (tajný – jen do správce hesel).
2. **Web:** site key do `web/js/config.js` → `TURNSTILE_SITE_KEY = "…"`.
3. **Funkce `login`:** Supabase → **Edge Functions → Secrets** → `TURNSTILE_SECRET_KEY` = secret key;
   pak nasadit novou verzi funkce `login` (Verify JWT zůstává vypnuté).
4. **Push** webu, počkat na nasazení a vyzkoušet přihlášení – CAPTCHA už běží, Supabase ji zatím nevyžaduje.
5. **Supabase → Authentication → Attack Protection** (dříve *Bot and Abuse Protection*) → **Enable CAPTCHA
   protection** → provider **Turnstile by Cloudflare** → Secret key → Save.
6. **Test:** přihlášení e-mailem i nickem, registrace, Forgot password, změna hesla v profilu.

Vypnutí v nouzi: v Supabase vypnout *Enable CAPTCHA protection* (web pak tokeny posílá zbytečně, nevadí).

**Test:** registrace v anonymním okně s `adiskop987+test@gmail.com` → mail od My Movie Diary (zkontrolovat i spam)
→ odkaz → přihlášení → zkušební účet smazat v Admin → Users.

## 7. Admin účet

1. Supabase → **Authentication → Users → Add user → Create new user**: e-mail
   `adiskop987+admin@gmail.com`, heslo ze správce hesel, **Auto Confirm User**.
2. SQL Editor:
   ```sql
   update public.profiles
   set username = 'admin', is_admin = true
   where id = (select id from auth.users where email = 'adiskop987+admin@gmail.com');
   ```

### 7b. Další správce a vlastník (V4.4.6)

Další správce dostane **vlastní samostatný účet jen pro správu** – stejně jako hlavní admin účet výš.
Na svém osobním účtu zůstane běžný uživatel a heslo k hlavnímu admin účtu nikdy nedostane.

1. Po migraci `20261124100000_admin_team_film_details.sql` jednou nastav **vlastníka** (jen ten smí dělat
   a rušit správce a měnit účty jiných správců):
   ```sql
   update public.profiles
   set is_owner = true
   where id = (select id from auth.users where email = 'adiskop987+admin@gmail.com');
   ```
2. Supabase → **Authentication → Users → Add user → Create new user**: e-mail nového správce
   (např. `spravce@example.com`), dočasné heslo, **Auto Confirm User**. Jeden e-mail = jeden účet: když
   už má na webu osobní účet se stejnou adresou, použij jinou (nebo variantu s `+admin`, pokud ji jeho
   pošta umí – Gmail ano, Seznam ne).
3. SQL Editor (nick bez diakritiky, 3–20 znaků):
   ```sql
   update public.profiles
   set username = 'Agent_X', is_admin = true
   where id = (select id from auth.users where email = 'spravce@example.com');
   ```
   Od V4.4.6.1 se správci jmenují **agenti** a nick mají `Agent_` + písmeno (`Agent_A`). Vyhrazená slova
   (*admin*, *agent*, *staff*…) smí v nicku mít jen agent – migrace `20261125100000_agent_nicknames.sql`.
   Roli jde od V4.4.6 dát i z webu: přihlášený vlastník → Admin → Users → **Make agent**; nick si pak agent
   změní sám v Settings.
4. Dočasné heslo pošli jinou cestou než e-mail s adresou účtu (SMS, osobně); správce si ho hned změní
   v **Settings → Change password**. Návod pro správce: `docs/admin-guide.md` (odkaz v admin panelu).
5. Když měl k hlavnímu admin účtu přístup někdo další, změň jeho heslo; když znal i `MMD_ADMIN_KEY`
   (skripty), vygeneruj nový a ulož ho do **Edge Functions → Secrets** – správce ho nepotřebuje.
6. Odebrání správce: vlastník → Users → **Remove admin** (nebo v SQL `is_admin = false`).

## 8. Admin panel

1. Migrace `20261105050000_admin_panel.sql` (pravidla pro správce).
2. Edge Function `admin` (Deploy a new function → Via Editor, obsah `supabase/functions/admin/index.ts`)
   a u ní **vypnout Verify JWT** – funkce si ověřuje přihlášení a správce sama.
3. Na webu se správci ukáže v hlavičce odkaz **Admin**.

4. **Smazání vlastního účtu (V2.3):** Edge Function `account` (Deploy a new function → Via Editor, obsah
   `supabase/functions/account/index.ts`) a u ní **vypnout Verify JWT** – ověřuje si přihlášení sama.

5. **Požadavky na filmy (V3.5.1):** Edge Function `requests` (Deploy a new function → Via Editor, obsah
   `supabase/functions/requests/index.ts`) a u ní **vypnout Verify JWT** – ověřuje si přihlášení sama.
   Používá stejné tajemství `TMDB_READ_TOKEN` jako `tmdb` a `admin`. Požadavky se vyřizují v admin panelu,
   záložka **Requests** (funkce `admin` musí být nasazená v nové verzi).

6. **Požadavky na kolekce (V3.5.2):** po migraci `20261108110000_collection_requests.sql` znovu nasadit funkce
   `requests`, `admin` **a `tmdb`** (akce `seed-sync` a import, který nemaže filmy z požadavků).

7. **Úpravy z aplikace do seedu (V3.5.2.1):** migrace `20261108130000_seed_sync_app_edits.sql`, znovu nasadit
   `admin` a `tmdb`.

8. **Hlídání nových dílů (V3.5.2.3):** migrace `20261108140000_series_watch.sql`, znovu nasadit `admin` a `tmdb`
   (v tomhle pořadí – nová funkce `tmdb` ukládá sloupec, který přidává migrace). Kontrola se spustí sama
   při otevření admin panelu; série všech filmů doplní nejrychleji plný import (`./scripts/import.sh --all`),
   jinak se doplňují postupně při každé kontrole.

9. **Vlastní seznamy (V3.5.3):** migrace `20261109100000_lists.sql`. Žádná Edge Function – seznamy jdou přímo
   přes databázi (pravidla RLS).

10. **Komunita (V3.5.4):** migrace `20261109110000_community.sql`. Edge Functions beze změny.

11. **Přepracování postupu (V3.6.1):** migrace `20261109120000_seen_before.sql`. Edge Functions beze změny.

12. **Optimalizace (V3.6.2):** migrace `20261109130000_optimize.sql` (rychlejší pravidla RLS, indexy, smazaný
    nepoužívaný sloupec `universes.owner_id`). Jde spustit i opakovaně. Edge Functions beze změny.
    Testy logiky webu: v kořeni repozitáře `node --test` (Node.js 20+, viz `tests/README.md`).

13. **Nastavení (V4.0):** bez migrace a bez změny Edge Functions – stačí nahrát web (push).
14. **Mobil (V4.1.1–V4.1.2):** bez migrace a bez změny Edge Functions – stačí nahrát web (push).
15. **Sledování seznamů (V4.1.3):** migrace `20261117100000_list_follows.sql` (sledování, trend, počty
    zobrazení od nuly – vynulují se jen při prvním spuštění). Edge Functions beze změny.
16. **Jazyky rozhraní (V4.2.1):** bez migrace a bez změny Edge Functions – stačí nahrát web (push).
    Nový jazyk = nový soubor `web/js/i18n/<kód>.js` (kopie `en.js` s přeloženými hodnotami) + kód
    v `LANGUAGES` a `LOCALES` (`texts.js`) a v `SETTING_OPTIONS.language` (`settings.js`).
17. **Přeložené názvy (V4.2.2):** migrace `20261118100000_film_translations.sql`, pak znovu nasadit Edge
    Functions **`tmdb`** a **`admin`** (Verify JWT dál vypnuté) a jednou spustit `./scripts/translate.sh`
    (projde celý katalog, pár minut). Další filmy překládá sám import a admin panel; `import.sh` navíc na konci
    doplní, co chybí. Názvy kolekcí, kategorie a poznámky cest jsou v `web/js/i18n/catalog.<jazyk>.json` –
    novou kolekci stačí doplnit tam (jinak se ukáže anglicky).
18. **Editor a požadavky (V4.3.1):** migrace `20261118110000_editor_requests.sql`, pak znovu nasadit Edge
    Functions **`admin`** a **`requests`** (Verify JWT dál vypnuté). Funkce `tmdb` beze změny.
19. **Stavitel kolekcí a westerny (V4.3.2):** migrace `20261118120000_western.sql` (kategorie Western), znovu
    nasadit Edge Function **`admin`**, pak `./scripts/add-pack.sh supabase/packs/v4.3.2-westerns.json` – propíše
    do seedu změny z aplikace, přidá kolekce z balíčku na konec seedu (Winnetou dostane kategorii Western)
    a naimportuje je. Seed pak commitni. Filmy, které import nenašel, jsou v `import-reports/`.
20. **Odpovědi na požadavky a podobné kolekce (V4.3.3):** migrace `20261118130000_request_answers.sql`, pak znovu
    nasadit Edge Function **`admin`**. Funkce `requests` a `tmdb` beze změny.
21. **Překlady kolekcí a průvodce (V4.3.4):** migrace `20261119100000_collection_translations.sql`, pak znovu
    nasadit Edge Function **`admin`**. Potom v admin panelu záložka **Translations → Check with TMDB** a projít
    rozdíly (*Use* / *Keep ours* / oprava). Opravy se ukážou po obnovení stránky, bez nového vydání.
22. **Režiséři a klasika (V4.3.5):** migrace `20261120100000_directors.sql` (typ kolekce `director`), znovu
    nasadit Edge Function **`admin`** (`tmdb` má jen upravený typ – nasazovat nemusí), pak `./scripts/add-pack.sh supabase/packs/v4.3.5-directors.json`
    (propíše změny z aplikace do seedu, přidá 17 kolekcí, Sergia Leoneho přepne na režiséra a naimportuje).
    Seed pak commitni; nenalezené filmy jsou v `import-reports/`.
23. **Série a monstra (V4.3.6):** bez migrace a beze změn funkcí – jen `./scripts/add-pack.sh
    supabase/packs/v4.3.6-series-monsters.json`, seed commitnout. Potom v admin panelu Translations → Check with TMDB
    → *Use TMDB for untranslated* (názvy nových kolekcí v dalších jazycích).
24. **Anime a česká klasika (V4.3.7):** nejdřív migrace `20261121100000_anime_czech.sql` (kategorie Anime
    a Czech & Slovak – bez ní import balíček odmítne), Edge Functions beze změny, pak `./scripts/add-pack.sh
    supabase/packs/v4.3.7-anime-czech.json` a commit seedu. Pak zase Translations → Check with TMDB.
25. **Žánrové výběry a cesty (V4.3.8):** bez migrace a beze změn funkcí – `./scripts/add-pack.sh
    supabase/packs/v4.3.8-genre-picks.json` a commit seedu.
26. **Výhody za úroveň a Elite (V4.4):** migrace `20261122100000_level_perks.sql`, pak znovu nasadit Edge Functions
    **`requests`** (limity podle úrovně) a **`admin`** (úroveň a odznaky v seznamu uživatelů). Elite se přiděluje
    v admin panelu → Users → *★ Make Elite*.
27. **Animáky (V4.4.1):** bez migrace a beze změn funkcí – `./scripts/add-pack.sh supabase/packs/v4.4.1-animation.json`
    (28 nových kolekcí, 21 kolekcím z požadavků nové popisy) a commit seedu. Pak Translations → Check with TMDB.
28. **Režiséři, série a výběry (V4.4.2):** bez migrace a beze změn funkcí – `./scripts/add-pack.sh
    supabase/packs/v4.4.2-directors-series.json` (70 nových kolekcí) a commit seedu. Pak Translations → Check with TMDB.
29. **Velké seznamy a klasici (V4.4.3):** bez migrace a beze změn funkcí – `./scripts/add-pack.sh
    supabase/packs/v4.4.3-lists-masters.json` (16 nových kolekcí) a commit seedu. Pak Translations → Check with TMDB.
30. **Kinematografie zemí a režiséři (V4.4.4):** bez migrace a beze změn funkcí – `./scripts/add-pack.sh
    supabase/packs/v4.4.4-world-directors.json` (50 nových kolekcí) a commit seedu. Pak Translations → Check with TMDB.
31. **Coming soon: hledání a filtr (V4.4.5):** bez migrace a beze změn funkcí – `./scripts/add-pack.sh
    supabase/packs/v4.4.5-coming-soon.json` (balíček jen přidá 14 filmů do existujících kolekcí – `addFilms`)
    a commit seedu.
32. **Optimalizace rozhraní a rozšíření admin týmu (V4.4.6):** migrace `20261124100000_admin_team_film_details.sql`
    (vlastník, deník správců, původní jazyk filmu, trailer), pak znovu nasadit Edge Functions **`tmdb`** a **`admin`**
    (Verify JWT dál vypnuté). Potom `./scripts/add-pack.sh supabase/packs/v4.4.6-fixes.json` (opravy špatně
    spárovaných filmů, samostatné filmy Bud Spencera a Terence Hilla, Short Circuit) – na konci importu se spustí
    i překlady, které si zjistí původní jazyk filmů (české filmy česky); kdyby se přerušily, `./scripts/translate.sh`.
    Commit seedu. Nakonec vlastník a další správce podle **7b**.
33. **Agenti (V4.4.6.1):** migrace `20261125100000_agent_nicknames.sql` (vyhrazená slova v nickách – agent smí
    *admin*, *agent*…, běžný uživatel ne), znovu nasadit Edge Function **`admin`** (Verify JWT vypnuté). Nicky agentů
    přejmenovat podle **7b** (`Agent_A`, `Agent_F`).
34. **E-maily v jazyce uživatele (V4.4.6.2):** bez migrace a beze změn funkcí – v Supabase znovu vložit tři šablony
    e-mailů i s předměty podle **6b**, hned potom vyzkoušet *Forgot password?* (účet bez jazyka → anglicky). Pak push
    webu, přihlásit se, v Settings změnit jazyk a obnovu hesla zkusit znovu – e-mail přijde v novém jazyce.
35. **Změna e-mailu v Settings (V4.4.6.3):** bez migrace a beze změn funkcí – v Supabase podle **6b** vložit a zapnout
    oznámení *Email address changed* a teprve potom vypnout *Secure email change*. Pak push webu a vyzkoušet změnu na
    testovacím účtu (e-mail s odkazem na novou adresu, po potvrzení oznámení na starou).
36. **Stránka filmu (V4.5):** migrace `20261224100000_film_details.sql`, potom znovu nasadit Edge Function **`tmdb`**
    (Verify JWT vypnuté). Import ani skripty nejsou potřeba – herci a štáb se stáhnou, až film někdo poprvé otevře.
37. **Automatické řazení a kolekce herců (V4.6):** migrace `20261225100000_collection_filing.sql`, potom znovu nasadit
    Edge Function **`admin`** (Verify JWT vypnuté). Po nasazení webu v admin panelu → *Collections* kliknout na
    **Link … collections to TMDB** a projít nejasné kolekce (*Which one is it?*) a návrhy. Import ani skripty nejsou potřeba.
38. **Lepší hledání (V4.7):** migrace `20261226100000_description_search.sql`. Edge Functions, import ani skripty
    nejsou potřeba; do spuštění migrace web jen nehledá v popisech.
39. **Oblíbené a Naskoč zpět (V4.8):** migrace `20261227100000_favorites.sql`. Edge Functions, import ani skripty
    nejsou potřeba; do spuštění migrace se srdíčka ani řada Naskoč zpět neukážou.
40. **Vzhledy (V4.9):** jen push – žádná migrace, Edge Function, import ani skript.
41. **Víc barev a vlastní barva (V4.9.1):** jen push – žádná migrace, Edge Function, import ani skript.
42. **Obnova dat z TMDB (V4.10):** migrace `20261228100000_tmdb_refresh.sql` (sama zapne rozšíření `pg_cron` a `pg_net`
    a založí hodinovou úlohu), potom Edge Function **`tmdb`** (Verify JWT vypnuté). Import ani skripty nejsou potřeba.
    Vyzkoušet v SQL Editoru: `select public.run_tmdb_refresh();` a po půl minutě
    `select created, status_code, content from net._http_response order by created desc limit 5;` – má tam být
    `200` a `{"refreshed":20,…}`. Běhy plánovače: `select status, start_time, return_message from cron.job_run_details
    order by start_time desc limit 5;`. Vypnutí: `select cron.unschedule('tmdb-refresh');`.
43. **Rychlejší načítání (V4.11):** migrace `20261229100000_catalog_sync.sql`. Edge Functions, import ani skripty nejsou
    potřeba; do spuštění migrace web načítá katalog po staru. Číslo sestavení doplňuje do webu samo nasazení (GitHub Actions).
44. **Vánoce, romantika a dramata (V4.12.1):** nejdřív migrace `20261230100000_category_romance.sql` (kategorie Romance –
    bez ní import nové kolekce odmítne), pak `./scripts/add-pack.sh supabase/packs/v4.12.1-christmas-romance-drama.json`
    a commit seedu. Edge Functions beze změn.
45. **Hromadné doplnění katalogu (V4.12.2):** migrace `20261231100000_catalog_fill.sql` (založí úlohu `catalog-fill`, sama nic
    nespustí), potom Edge Function **`tmdb`** (Verify JWT vypnuté) a push. Funkce `admin`, import ani skripty nejsou potřeba.
    Pak v admin panelu na záložce Collections kliknout na **Start**. Výsledky dávek:
    `select created, status_code, content from net._http_response order by created desc limit 5;` – má tam být
    `200` a `{"run":true,…,"added":…}`. Vypnutí úplně: `select cron.unschedule('catalog-fill');`.
    Potom ještě migrace `20261231110000_catalog_fill_upcoming.sql` (chystané filmy se přidávají i nad 16 000), jde spustit za běhu.

**Seed a admin panel (od V3.5.2.1):** seed je zdroj pravdy pro import, ale **úpravy z aplikace se neztratí** –
databáze si je pamatuje (`universe_items.source`, `universes.source`, tabulka `seed_removals`) a `import.sh`
je před importem propíše do `universes.json` (`sync-seed.sh`): filmy z požadavků, kolekce ze série, přidání /
úprava / přesun / odebrání filmu, úprava / nová / smazaná kolekce. Nic se nekopíruje ručně.
- Upravíš-li **tutéž kolekci** v admin panelu i ručně v seedu (před syncem), u filmů upravených v admin panelu
  vyhraje admin panel (databáze); ručně přidané řádky zůstanou.
- **Pořadí kolekcí na přehledu** (šipky v admin panelu) se do seedu nepropisuje – určuje ho pořadí bloků
  v souboru.
- Filmy přijaté **bez kolekce** v seedu nejsou a import je nemaže.

## 9. Aktualizace knihovny Supabase (web/vendor)

Web používá odlehčené `supabase-js` jako jeden předpřipravený soubor – jen přihlášení a dotazy do
databáze, bez Realtime / Storage / Functions (V2.7). Nová verze (jednou za čas, není nutné):
```bash
mkdir /tmp/sb && cd /tmp/sb && npm init -y && npm install @supabase/supabase-js esbuild
node <cesta k repozitáři>/scripts/vendor/build.mjs
```
Skript vytvoří `web/vendor/supabase-lite-<verze>.min.js`. Starý soubor smazat a název upravit
v `web/js/supabase.js`, `web/index.html` (modulepreload) a `web/sw.js` (seznam SHELL + zvýšit `VERSION`).

## 9b. Minifikace při nasazení (V2.7)

Workflow `Deploy to GitHub Pages` před nahráním zmenší JS a CSS (esbuild). Nic se nenastavuje; když by krok
selhal (např. chyba syntaxe v JS), nasazení se zastaví a stará verze webu zůstane online – chyba je vidět
v záložce Actions. Lokálně se web dál spouští přímo ze zdrojáků.

**Nasadit znovu bez změny ve `web/`** (např. když GitHub Pages hlásí „Deployment failed, try again later“):
**Actions → Deploy to GitHub Pages → Run workflow → main**. Prázdný commit nestačí – workflow se při pushi spouští
jen tehdy, když se změní složka `web/`. *Re-run* starého běhu používá stejný zabalený web.

## 10. Keep-alive

GitHub Action `keep-alive.yml` volá každé 3 dny databázovou funkci `ping()`.
Ruční spuštění: **Actions → Keep Supabase awake → Run workflow**; výsledek je vidět
v tabulce `heartbeat`.
