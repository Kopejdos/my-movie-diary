-- =====================================================================
-- My Movie Diary – údaje pro stránku filmu (V4.5)
-- Spouští se jednou v Supabase → SQL Editor. Jde spustit i opakovaně.
--
-- Žánry, země, studia, herci a štáb z TMDB – jeden záznam na film, stranou od tabulky films,
-- aby se nestahovaly s katalogem. Plní je Edge Function tmdb (akce film-details), když film
-- někdo poprvé otevře; chystané filmy obnovuje po 30 dnech, ostatní po 180.
-- Čísla osob a studií z TMDB se ukládají i pro automatické řazení do kolekcí (V4.6).
-- =====================================================================

create table if not exists public.film_details (
    tmdb_id     integer primary key references public.films (tmdb_id) on delete cascade,
    genres      integer[]   not null default '{}',     -- čísla žánrů TMDB (názvy v web/js/i18n)
    countries   text[]      not null default '{}',     -- kódy zemí ISO 3166-1 (u zaniklých kódy TMDB)
    studios     jsonb       not null default '[]',     -- [{ id, name }]
    actors      jsonb       not null default '[]',     -- [{ id, name, character, photo }] v pořadí titulků
    crew        jsonb       not null default '[]',     -- [{ id, name, role }], role: director | writer | music | camera
    fetched_at  timestamptz not null default now()
);

comment on table public.film_details is
    'Údaje z TMDB pro stránku filmu (V4.5) – zapisuje jen Edge Function tmdb (akce film-details)';

alter table public.film_details enable row level security;

drop policy if exists "Film details are public" on public.film_details;
create policy "Film details are public"
    on public.film_details for select
    using (true);

-- Číst smí každý, zapisovat jen Edge Function přes serverový klíč
revoke all on public.film_details from anon, authenticated;
grant select on public.film_details to anon, authenticated;
grant all on public.film_details to service_role;

notify pgrst, 'reload schema';
