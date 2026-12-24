-- =====================================================================
-- My Movie Diary – oblíbené a „Naskoč zpět“ (V4.8)
-- Spouští se jednou v Supabase → SQL Editor. Jde spustit i opakovaně.
--
--   film_favorites       – oblíbené filmy (❤), i chystané a neviděné
--   collection_favorites – oblíbené kolekce
--   jump_back_hidden     – „Teď ne“ v řadě Naskoč zpět (film se do data neukáže)
--   user_favorites()     – oblíbené podle nicku: veřejný profil, přítel, nebo já sám
--
-- Tabulky vidí jen majitel; ostatní čtou oblíbené přes funkci (stejná pravidla jako public_profile).
-- Skryté filmy nevidí nikdo jiný. Oblíbené nedávají XP.
-- =====================================================================

create table if not exists public.film_favorites (
    user_id   uuid        not null default auth.uid() references public.profiles (id) on delete cascade,
    tmdb_id   integer     not null references public.films (tmdb_id) on delete cascade,
    added_at  timestamptz not null default now(),
    primary key (user_id, tmdb_id)
);

create table if not exists public.collection_favorites (
    user_id     uuid        not null default auth.uid() references public.profiles (id) on delete cascade,
    universe_id bigint      not null references public.universes (id) on delete cascade,
    added_at    timestamptz not null default now(),
    primary key (user_id, universe_id)
);

create table if not exists public.jump_back_hidden (
    user_id       uuid    not null default auth.uid() references public.profiles (id) on delete cascade,
    tmdb_id       integer not null references public.films (tmdb_id) on delete cascade,
    hidden_until  date    not null,
    primary key (user_id, tmdb_id)
);

comment on table public.film_favorites       is 'Oblíbené filmy (V4.8)';
comment on table public.collection_favorites is 'Oblíbené kolekce (V4.8)';
comment on table public.jump_back_hidden     is 'Naskoč zpět: film se do data hidden_until nenabízí (V4.8)';

-- Mazání filmu nebo kolekce hledá řádky podle druhého sloupce klíče
create index if not exists film_favorites_film_idx           on public.film_favorites (tmdb_id);
create index if not exists collection_favorites_universe_idx on public.collection_favorites (universe_id);
create index if not exists jump_back_hidden_film_idx         on public.jump_back_hidden (tmdb_id);

alter table public.film_favorites       enable row level security;
alter table public.collection_favorites enable row level security;
alter table public.jump_back_hidden     enable row level security;

drop policy if exists "Own film favorites" on public.film_favorites;
create policy "Own film favorites"
    on public.film_favorites for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

drop policy if exists "Own collection favorites" on public.collection_favorites;
create policy "Own collection favorites"
    on public.collection_favorites for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

drop policy if exists "Own hidden jump back films" on public.jump_back_hidden;
create policy "Own hidden jump back films"
    on public.jump_back_hidden for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

revoke all on public.film_favorites, public.collection_favorites, public.jump_back_hidden from anon, authenticated;
grant select, insert, delete         on public.film_favorites, public.collection_favorites to authenticated;
grant select, insert, update, delete on public.jump_back_hidden                            to authenticated;

-- ---------------------------------------------------------------------
-- Oblíbené podle nicku. null = účet neexistuje, nebo je na mě soukromý.
-- films: [{ tmdb_id, film }], collections: [id kolekce]; naposledy přidané první.
-- ---------------------------------------------------------------------
create or replace function public.user_favorites(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    target public.profiles%rowtype;
begin
    select * into target from public.profiles where lower(username) = lower(p_username);
    if not found then return null; end if;
    if not (target.is_public
            or coalesce(target.id = auth.uid(), false)
            or public.are_friends(auth.uid(), target.id)) then
        return null;
    end if;

    return jsonb_build_object(
        'films', coalesce((
            select jsonb_agg(
                jsonb_build_object(
                    'tmdb_id', v.tmdb_id,
                    'film', jsonb_build_object(
                        'title', f.title,
                        'poster_path', f.poster_path,
                        'release_date', f.release_date,
                        'runtime', f.runtime))
                order by v.added_at desc, v.tmdb_id)
            from public.film_favorites v
            join public.films f on f.tmdb_id = v.tmdb_id
            where v.user_id = target.id
        ), '[]'::jsonb),
        'collections', coalesce((
            select jsonb_agg(v.universe_id order by v.added_at desc, v.universe_id)
            from public.collection_favorites v
            where v.user_id = target.id
        ), '[]'::jsonb)
    );
end;
$$;

revoke execute on function public.user_favorites(text) from public;
grant  execute on function public.user_favorites(text) to anon, authenticated;

notify pgrst, 'reload schema';
