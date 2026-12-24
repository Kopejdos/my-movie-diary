-- =====================================================================
-- My Movie Diary – automatické řazení filmů do kolekcí a typ Actors (V4.6)
-- Spouští se jednou v Supabase → SQL Editor. Jde spustit i opakovaně.
--
-- 1. Typ kolekce „actor“ (herec) – záložka Actors, achievement Starstruck.
-- 2. collection_sources – odkud se kolekce plní: osoba (režisér, herec) nebo studio v TMDB.
--    Kolekce může mít víc zdrojů (Joel & Ethan Coen, Marvel, DC). mode:
--      auto    = nový film se do kolekce přidá sám,
--      suggest = nový film se jen navrhne v admin panelu.
-- 3. collection_suggestions – navržené filmy; rozhodnutý návrh se znovu nenabídne.
-- 4. films.filed_at – kdy se film zařadil; null = nový film, který na zařazení čeká
--    (z balíčku / importu se zařadí při dalším otevření admin panelu).
-- 5. compute_user_xp – achievement za kolekce herců (stejně jako web).
-- 6. admin_save_collection – film, který do kolekce mezitím přidalo automatické řazení,
--    uložení editoru nezastaví (převezme údaje z editoru).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Typ kolekce
-- ---------------------------------------------------------------------
alter table public.universes drop constraint if exists universes_kind_check;
alter table public.universes
    add constraint universes_kind_check
    check (kind in ('series', 'studio', 'genre', 'path', 'director', 'actor'));

comment on column public.universes.kind is
    'Typ kolekce: series (série), studio, genre (žánrový výběr), path (cesta), director (režisér, V4.3.5), actor (herec, V4.6)';

-- ---------------------------------------------------------------------
-- 2. Zdroje kolekcí
-- ---------------------------------------------------------------------
create table if not exists public.collection_sources (
    id           bigint generated always as identity primary key,
    universe_id  bigint not null references public.universes (id) on delete cascade,
    role         text not null check (role in ('director', 'actor', 'studio')),
    tmdb_id      integer not null check (tmdb_id > 0),
    name         text not null,
    mode         text not null default 'suggest' check (mode in ('auto', 'suggest')),
    created_at   timestamptz not null default now(),
    unique (universe_id, role, tmdb_id)
);
create index if not exists collection_sources_lookup_idx on public.collection_sources (role, tmdb_id);

alter table public.collection_sources enable row level security;     -- žádné pravidlo: jen Edge Functions
grant all on public.collection_sources to service_role;
comment on table public.collection_sources is
    'Odkud se kolekce plní – režisér / herec (osoba TMDB) nebo studio (společnost TMDB), V4.6';

-- MCU je typ série, ale nové filmy Marvel Studios (TMDB 420) do něj patří vždycky
insert into public.collection_sources (universe_id, role, tmdb_id, name, mode)
select u.id, 'studio', 420, 'Marvel Studios', 'auto'
from public.universes u
where u.slug = 'mcu'
on conflict (universe_id, role, tmdb_id) do nothing;

-- ---------------------------------------------------------------------
-- 3. Návrhy
-- ---------------------------------------------------------------------
create table if not exists public.collection_suggestions (
    id           bigint generated always as identity primary key,
    universe_id  bigint not null references public.universes (id) on delete cascade,
    tmdb_id      integer not null references public.films (tmdb_id) on delete cascade,
    role         text not null check (role in ('director', 'actor', 'studio')),
    source_name  text not null,
    status       text not null default 'pending' check (status in ('pending', 'added', 'dismissed')),
    found_at     timestamptz not null default now(),
    decided_at   timestamptz,
    unique (universe_id, tmdb_id)
);
create index if not exists collection_suggestions_status_idx on public.collection_suggestions (status);

alter table public.collection_suggestions enable row level security;     -- žádné pravidlo: jen Edge Functions
grant all on public.collection_suggestions to service_role;
comment on table public.collection_suggestions is
    'Filmy navržené do kolekcí podle režiséra, herce nebo studia (V4.6)';

-- ---------------------------------------------------------------------
-- 4. Fronta nových filmů – dosavadní katalog se bere jako zařazený (jen při prvním spuštění)
-- ---------------------------------------------------------------------
do $$
begin
    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'films' and column_name = 'filed_at'
    ) then
        alter table public.films add column filed_at timestamptz;
        update public.films set filed_at = now();
    end if;
end;
$$;
create index if not exists films_unfiled_idx on public.films (tmdb_id) where filed_at is null;
comment on column public.films.filed_at is
    'Kdy se film zařadil do kolekcí podle collection_sources; null = nový film, čeká na zařazení (V4.6)';

-- ---------------------------------------------------------------------
-- 5. XP – kolekce herců se počítají jako kolekce režisérů (jinak beze změny proti V4.4)
-- ---------------------------------------------------------------------
create or replace function public.compute_user_xp(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    with w as (
        select w.tmdb_id, w.watched_on, coalesce(w.seen_before, false) as seen_before, coalesce(f.runtime, 0) as runtime
        from public.watches w
        left join public.films f on f.tmdb_id = w.tmdb_id
        where w.user_id = p_user
    ),
    seen as (select distinct tmdb_id from w),
    stats as (
        select
            (select count(*) from w)::integer as total,
            (select count(*) from seen)::integer as distinct_films,
            ((select coalesce(sum(runtime), 0) from w where not seen_before) / 60)::integer as hours,
            (select coalesce(max(c), 0) from (select count(*) as c from w where not seen_before group by watched_on) d)::integer as best_day,
            (select coalesce(max(c), 0) from (select count(*) as c from w group by tmdb_id) r)::integer as most_rewatched
    ),
    today as (select (now() at time zone 'Europe/Prague')::date as d),
    req as (
        select distinct i.universe_id, i.tmdb_id
        from public.universe_items i
        join public.films f on f.tmdb_id = i.tmdb_id
        cross join today
        where not i.is_optional
          and not (case when f.release_date is not null then f.release_date > today.d else coalesce(i.is_upcoming, false) end)
    ),
    uni as (
        select r.universe_id, u.kind, count(*)::integer as n,
               bool_and(exists (select 1 from seen s where s.tmdb_id = r.tmdb_id)) as complete
        from req r
        join public.universes u on u.id = r.universe_id
        group by r.universe_id, u.kind
    ),
    done as (select * from uni where complete),
    fans as (
        select public.tiers_xp(
                   (select count(*) from done d join public.universe_categories l on l.universe_id = d.universe_id and l.category_id = c.id)::integer,
                   public.scaled_tiers(array[1, 3, 5], cnt.n)) as xp
        from public.categories c
        cross join lateral (
            select count(*)::integer as n from uni u
            join public.universe_categories l on l.universe_id = u.universe_id and l.category_id = c.id
        ) cnt
        where cnt.n > 0
    )
    select (
        s.distinct_films * 10
        + (s.total - s.distinct_films) * 3
        + coalesce((select sum(n) from done), 0)::integer * 10
        + public.tiers_xp(s.distinct_films, array[1])
        + public.tiers_xp(s.distinct_films, array[10, 50, 100, 200, 500, 1000])
        + public.tiers_xp(s.hours, array[24, 100, 200, 500, 1000])
        + public.tiers_xp(s.best_day, array[3, 5, 8])
        + public.tiers_xp(s.most_rewatched, array[3, 5, 10])
        + public.tiers_xp((select count(*) from done)::integer, array[1, 5, 10, 20, 50])
        + coalesce((select public.tiers_xp((select count(*) from done where kind = 'path')::integer,
                                           public.scaled_tiers(array[1, 3, 5], count(*)::integer))
                    from uni where kind = 'path' having count(*) > 0), 0)
        + coalesce((select public.tiers_xp((select count(*) from done where kind = 'director')::integer,
                                           public.scaled_tiers(array[1, 3, 5], count(*)::integer))
                    from uni where kind = 'director' having count(*) > 0), 0)
        + coalesce((select public.tiers_xp((select count(*) from done where kind = 'actor')::integer,
                                           public.scaled_tiers(array[1, 3, 5], count(*)::integer))
                    from uni where kind = 'actor' having count(*) > 0), 0)
        + coalesce((select sum(xp) from fans), 0)::integer
    )::integer
    from stats s;
$$;

revoke execute on function public.compute_user_xp(uuid) from public, anon, authenticated;
grant execute on function public.compute_user_xp(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 6. Uložení kolekce – beze změny proti V4.3.1 kromě „on conflict“ u nového filmu
-- ---------------------------------------------------------------------
create or replace function public.admin_save_collection(
    p_universe_id bigint,
    p_universe    jsonb,
    p_categories  bigint[],
    p_items       jsonb,
    p_removed     bigint[]
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    v_item      jsonb;
    v_position  integer := 0;
    v_updated   integer := 0;
    v_inserted  integer := 0;
    v_removed   integer := 0;
    v_count     integer;
    v_group     text;
    v_franchise text;
    v_label     text;
    v_note      text;
    v_story     integer;
    v_optional  boolean;
begin
    if not public.is_admin() then
        raise exception 'forbidden' using errcode = '42501';
    end if;
    if not exists (select 1 from public.universes u where u.id = p_universe_id) then
        raise exception 'collection_not_found';
    end if;

    -- Údaje kolekce (jen poslané klíče)
    if p_universe is not null and p_universe <> '{}'::jsonb then
        if p_universe ? 'name' and nullif(btrim(p_universe->>'name'), '') is null then
            raise exception 'name_required';
        end if;
        update public.universes u set
            name          = case when p_universe ? 'name' then left(btrim(p_universe->>'name'), 80) else u.name end,
            description   = case when p_universe ? 'description'
                                 then nullif(left(btrim(coalesce(p_universe->>'description', '')), 200), '')
                                 else u.description end,
            color         = case when p_universe ? 'color' then p_universe->>'color' else u.color end,
            kind          = case when p_universe ? 'kind' then p_universe->>'kind' else u.kind end,
            cover_tmdb_id = case when p_universe ? 'cover_tmdb_id' then (p_universe->>'cover_tmdb_id')::integer else u.cover_tmdb_id end
        where u.id = p_universe_id;
    end if;

    -- Kategorie: odebrat nezaškrtnuté, přidat nové (beze změny = žádný zápis)
    if p_categories is not null then
        delete from public.universe_categories uc
        where uc.universe_id = p_universe_id and not (uc.category_id = any (p_categories));
        insert into public.universe_categories (universe_id, category_id)
        select p_universe_id, c.id
        from public.categories c
        where c.id = any (p_categories)
        on conflict do nothing;
    end if;

    -- Odebrané filmy (trigger zapíše záznam pro sync-seed)
    if p_removed is not null and cardinality(p_removed) > 0 then
        delete from public.universe_items i
        where i.universe_id = p_universe_id and i.id = any (p_removed);
        get diagnostics v_removed = row_count;
    end if;

    -- Filmy v novém pořadí: změněné řádky přepsat, nové vložit
    for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
    loop
        v_position  := v_position + 1;
        v_group     := nullif(left(btrim(coalesce(v_item->>'group_label', '')), 60), '');
        v_franchise := nullif(left(btrim(coalesce(v_item->>'franchise', '')), 60), '');
        v_label     := nullif(left(btrim(coalesce(v_item->>'label', '')), 60), '');
        v_note      := nullif(left(btrim(coalesce(v_item->>'note', '')), 300), '');
        v_story     := case when (v_item->>'story_order') ~ '^[0-9]{1,3}$' and (v_item->>'story_order')::integer > 0
                            then (v_item->>'story_order')::integer end;
        v_optional  := coalesce((v_item->>'is_optional')::boolean, false);

        if v_item->>'id' is not null then
            update public.universe_items i set
                release_order = v_position,
                group_label   = v_group,
                franchise     = v_franchise,
                label         = v_label,
                story_order   = v_story,
                is_optional   = v_optional,
                note          = v_note
            where i.id = (v_item->>'id')::bigint
              and i.universe_id = p_universe_id
              and row(i.release_order, i.group_label, i.franchise, i.label, i.story_order, i.is_optional, i.note)
                  is distinct from row(v_position, v_group, v_franchise, v_label, v_story, v_optional, v_note);
            get diagnostics v_count = row_count;
            v_updated := v_updated + v_count;
        else
            insert into public.universe_items
                (universe_id, tmdb_id, release_order, group_label, franchise, label, story_order, is_optional, note, is_upcoming)
            select p_universe_id, f.tmdb_id, v_position, v_group, v_franchise, v_label, v_story, v_optional, v_note,
                   coalesce(f.release_date > current_date, true)
            from public.films f
            where f.tmdb_id = (v_item->>'tmdb_id')::integer
            on conflict (universe_id, tmdb_id) do update set
                release_order = excluded.release_order,
                group_label   = excluded.group_label,
                franchise     = excluded.franchise,
                label         = excluded.label,
                story_order   = excluded.story_order,
                is_optional   = excluded.is_optional,
                note          = excluded.note;
            get diagnostics v_count = row_count;
            if v_count = 0 then
                raise exception 'film_not_saved' using hint = 'Movie ' || (v_item->>'tmdb_id') || ' is not in films.';
            end if;
            v_inserted := v_inserted + 1;
        end if;
    end loop;

    return jsonb_build_object('updated', v_updated, 'inserted', v_inserted, 'removed', v_removed);
end;
$$;

revoke execute on function public.admin_save_collection(bigint, jsonb, bigint[], jsonb, bigint[]) from public, anon;
grant execute on function public.admin_save_collection(bigint, jsonb, bigint[], jsonb, bigint[]) to authenticated;

notify pgrst, 'reload schema';
