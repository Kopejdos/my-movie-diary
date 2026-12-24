-- =====================================================================
-- My Movie Diary – hromadné doplnění katalogu z TMDB (fáze 55b – V4.12.2)
-- Spouští se jednou v Supabase → SQL Editor. Jde spustit i opakovaně (stav a fronta zůstanou).
--
-- Agent v admin panelu klikne na Start. Databáze (pg_cron + pg_net) pak každých 10 minut zavolá
-- Edge Function tmdb, akci fill: ta vyhledá v TMDB nejznámější filmy, které v katalogu chybí,
-- a 20 z nich uloží. Na cíli (výchozí 12 000 filmů) se doplňování samo zastaví; víc než 16 000
-- nastavit nejde. Potom se už jen jednou týdně doplní nově oznámené filmy do Coming soon.
--
-- Co se má udělat, určuje vždy databáze (catalog_fill_claim) – akce fill je veřejná, ale
-- opakované volání nic neurychlí: mezi dávkami musí uběhnout 5 minut.
--
-- Filmy se zařadí jen do kolekcí s režimem „přidávat rovnou“ (režiséři, MCU). Studia v režimu
-- „navrhovat“ se přeskočí – jen Warner Bros. by měl stovky návrhů.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Stav, zdroje a fronta
-- ---------------------------------------------------------------------
create table if not exists public.catalog_fill (
    id               integer primary key default 1 check (id = 1),      -- jediný řádek
    running          boolean     not null default false,
    target           integer     not null default 12000 check (target between 1 and 16000),
    started_at       timestamptz,
    finished_at      timestamptz,          -- null = ještě nedoběhlo (nebo je pozastavené)
    last_run_at      timestamptz,
    last_added       integer     not null default 0,
    last_error       text,
    upcoming_scan_at timestamptz
);
insert into public.catalog_fill (id) values (1) on conflict (id) do nothing;

create table if not exists public.catalog_fill_sources (
    source     text primary key,           -- co se v TMDB hledá, určuje Edge Function (FILL_SOURCES)
    priority   integer not null,           -- menší dřív; stejné se střídají podle pořadí v TMDB
    quota      integer,                    -- kolik filmů nejvýš přidat; null = bez omezení
    max_pages  integer not null,           -- stránky po 20 filmech, TMDB jich dovolí nejvýš 500
    upcoming   boolean not null default false,
    next_page  integer not null default 1,
    done       boolean not null default false
);
insert into public.catalog_fill_sources (source, priority, quota, max_pages, upcoming) values
    ('upcoming',       1, null,  15, true),        -- nejočekávanější chystané filmy
    ('upcoming-czech', 1, null,   5, true),        -- chystané české filmy
    ('czech',          2,  800, 100, false),
    ('slovak',         2,  200,  50, false),
    ('world-classic',  3, 2000, 500, false),       -- do roku 1999
    ('world',          3, null, 500, false)        -- od roku 2000
on conflict (source) do nothing;

create table if not exists public.catalog_fill_queue (
    tmdb_id     integer primary key,       -- bez odkazu na films: film v katalogu ještě není
    source      text    not null references public.catalog_fill_sources (source),
    rank        integer not null,          -- pořadí v hledání TMDB
    title       text    not null,
    status      text    not null default 'waiting' check (status in ('waiting', 'added', 'skipped', 'removed')),
    reason      text,
    tries       integer not null default 0,
    decided_at  timestamptz
);
create index if not exists catalog_fill_queue_waiting_idx on public.catalog_fill_queue (source, rank) where status = 'waiting';
create index if not exists catalog_fill_queue_added_idx on public.catalog_fill_queue (decided_at desc) where status = 'added';

alter table public.catalog_fill         enable row level security;     -- žádná pravidla: jen funkce níže
alter table public.catalog_fill_sources enable row level security;
alter table public.catalog_fill_queue   enable row level security;
revoke all on public.catalog_fill, public.catalog_fill_sources, public.catalog_fill_queue from anon, authenticated;

comment on table public.catalog_fill is 'Stav hromadného doplňování katalogu z TMDB (V4.12.2)';
comment on table public.catalog_fill_queue is
    'Filmy nalezené v TMDB pro doplnění katalogu (V4.12.2); removed = vyřadil agent, znovu se nenabídne';

-- ---------------------------------------------------------------------
-- 2. Co je na řadě (volá jen Edge Function)
-- ---------------------------------------------------------------------

-- Zdroje, ze kterých se teď smí brát: ne ty, co mají splněný počet; po doběhnutí jen chystané filmy
create or replace function public.catalog_fill_active(p_upcoming_only boolean)
returns setof public.catalog_fill_sources
language sql
stable
security definer
set search_path = ''
as $$
    select s.*
    from public.catalog_fill_sources s
    where (s.upcoming or not p_upcoming_only)
      and (s.quota is null or s.quota > (
          select count(*) from public.catalog_fill_queue q where q.source = s.source and q.status = 'added'));
$$;

-- Zahájí dávku. { run: false } = teď nic; jinak { run, limit, upcoming_only, scan: [{ source, page }] }
create or replace function public.catalog_fill_claim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    state         public.catalog_fill%rowtype;
    total         integer;
    room          integer;
    upcoming_only boolean;
    scan          jsonb;
begin
    select * into state from public.catalog_fill where id = 1 for update;
    if state.last_run_at > now() - interval '5 minutes' then
        return '{"run": false}'::jsonb;
    end if;
    select count(*) into total from public.films;

    if state.running and total >= state.target then
        update public.catalog_fill set running = false, finished_at = now() where id = 1;
        state.running := false;
        state.finished_at := now();
    end if;
    if not state.running and state.finished_at is null then            -- nespuštěné nebo pozastavené
        return '{"run": false}'::jsonb;
    end if;

    upcoming_only := not state.running;
    -- Jednou týdně hledat nově oznámené filmy znovu od začátku
    if state.upcoming_scan_at is null or state.upcoming_scan_at < now() - interval '7 days' then
        update public.catalog_fill_sources set next_page = 1, done = false where upcoming;
        update public.catalog_fill set upcoming_scan_at = now() where id = 1;
    end if;

    room := case when upcoming_only then 16000 else state.target end - total;
    if room <= 0 then
        return '{"run": false}'::jsonb;
    end if;

    -- Do fronty dohledat zdroje, kterým docházejí filmy (až 5 stránek najednou)
    select jsonb_agg(jsonb_build_object('source', s.source, 'page', p.page) order by s.priority, s.source, p.page)
    into scan
    from public.catalog_fill_active(upcoming_only) s
    cross join lateral generate_series(s.next_page, least(s.next_page + 4, s.max_pages)) as p(page)
    where not s.done
      and (select count(*) from public.catalog_fill_queue q where q.source = s.source and q.status = 'waiting') < 40;

    if scan is null and not exists (
        select 1 from public.catalog_fill_queue q
        join public.catalog_fill_active(upcoming_only) s on s.source = q.source
        where q.status = 'waiting'
    ) then
        -- TMDB už nic dalšího nenabízí, i když cíl splněný není
        if state.running then
            update public.catalog_fill set running = false, finished_at = now() where id = 1;
        end if;
        return '{"run": false}'::jsonb;
    end if;

    update public.catalog_fill set last_run_at = now() where id = 1;
    return jsonb_build_object('run', true, 'limit', least(20, room), 'upcoming_only', upcoming_only,
                              'scan', coalesce(scan, '[]'::jsonb));
end;
$$;

-- Uloží jednu stránku hledání: p_films = [{ id, title }] v pořadí TMDB
create or replace function public.catalog_fill_found(p_source text, p_page integer, p_total_pages integer, p_films jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
    insert into public.catalog_fill_queue (tmdb_id, source, rank, title)
    select (f.film ->> 'id')::integer, p_source, p_page * 100 + f.position, left(f.film ->> 'title', 300)
    from jsonb_array_elements(p_films) with ordinality as f(film, position)
    where not exists (select 1 from public.films c where c.tmdb_id = (f.film ->> 'id')::integer)
    on conflict (tmdb_id) do nothing;

    update public.catalog_fill_sources
    set next_page = greatest(next_page, p_page + 1),
        done = done or p_page >= least(p_total_pages, max_pages)
    where source = p_source;
$$;

-- Další filmy z fronty; co mezitím do katalogu přidal někdo jiný, se přeskočí
create or replace function public.catalog_fill_next(p_limit integer, p_upcoming_only boolean)
returns table (tmdb_id integer, upcoming boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.catalog_fill_queue q
    set status = 'skipped', reason = 'already in the catalog', decided_at = now()
    where q.status = 'waiting' and exists (select 1 from public.films f where f.tmdb_id = q.tmdb_id);

    return query
    select q.tmdb_id, s.upcoming
    from public.catalog_fill_queue q
    join public.catalog_fill_active(p_upcoming_only) s on s.source = q.source
    where q.status = 'waiting'
    order by s.priority, q.rank, q.tmdb_id
    limit least(greatest(p_limit, 1), 20);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Zařazení do kolekcí (stejná pravidla jako v Edge Function admin: insertChronological, groupFor)
-- ---------------------------------------------------------------------
create or replace function public.catalog_fill_place(p_universe_id bigint, p_tmdb_id integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_kind   text;
    v_date   date;
    v_order  integer;
    v_group  text;
begin
    select u.kind into v_kind from public.universes u where u.id = p_universe_id for update;
    select f.release_date into v_date from public.films f where f.tmdb_id = p_tmdb_id;
    if v_kind is null
       or exists (select 1 from public.universe_items i where i.universe_id = p_universe_id and i.tmdb_id = p_tmdb_id)
       or exists (select 1 from public.collection_suggestions c
                  where c.universe_id = p_universe_id and c.tmdb_id = p_tmdb_id and c.status = 'dismissed') then
        return false;
    end if;

    -- Oddíl podle sousedního filmu; oddíly po desetiletích („1980s“) podle roku filmu
    select i.group_label into v_group
    from public.universe_items i
    join public.films f on f.tmdb_id = i.tmdb_id
    where i.universe_id = p_universe_id and f.release_date is not null
    order by (f.release_date <= v_date) desc,
             case when f.release_date <= v_date then -i.release_order else i.release_order end
    limit 1;
    if v_group ~ '^\d{4}s$' and v_date is not null then
        v_group := (extract(year from v_date)::integer / 10 * 10) || 's';
    end if;

    -- Před první film, který vyšel později (bez data = na konci); u cesty na konec
    if v_kind <> 'path' and v_date is not null then
        select i.release_order into v_order
        from public.universe_items i
        join public.films f on f.tmdb_id = i.tmdb_id
        where i.universe_id = p_universe_id and (f.release_date is null or f.release_date > v_date)
        order by i.release_order
        limit 1;
    end if;
    if v_order is null then
        select coalesce(max(i.release_order), 0) + 1 into v_order
        from public.universe_items i where i.universe_id = p_universe_id;
    else
        update public.universe_items i set release_order = i.release_order + 1
        where i.universe_id = p_universe_id and i.release_order >= v_order;
    end if;

    insert into public.universe_items (universe_id, tmdb_id, release_order, group_label, is_upcoming, source)
    values (p_universe_id, p_tmdb_id, v_order, v_group, v_date is null or v_date > current_date, 'request');
    return true;
end;
$$;

-- Výsledek dávky: p_results = [{ id, status: added | skipped | failed, reason }]; vrací počet zařazení
create or replace function public.catalog_fill_save(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    added  integer[];
    filed  integer := 0;
    pair   record;
begin
    select coalesce(array_agg((r ->> 'id')::integer), '{}') into added
    from jsonb_array_elements(p_results) r where r ->> 'status' = 'added';

    update public.catalog_fill_queue q
    set status = r ->> 'status', reason = r ->> 'reason', decided_at = now()
    from jsonb_array_elements(p_results) r
    where q.tmdb_id = (r ->> 'id')::integer and r ->> 'status' in ('added', 'skipped');

    -- Výpadek TMDB: film zůstane ve frontě, po pěti pokusech se vzdá
    update public.catalog_fill_queue q
    set tries = q.tries + 1,
        status = case when q.tries >= 4 then 'skipped' else 'waiting' end,
        reason = r ->> 'reason',
        decided_at = case when q.tries >= 4 then now() end
    from jsonb_array_elements(p_results) r
    where q.tmdb_id = (r ->> 'id')::integer and r ->> 'status' = 'failed';

    for pair in
        select distinct s.universe_id, d.tmdb_id, f.release_date
        from public.film_details d
        join public.films f on f.tmdb_id = d.tmdb_id
        join public.collection_sources s on s.mode = 'auto' and case s.role
            when 'director' then d.crew @> jsonb_build_array(jsonb_build_object('id', s.tmdb_id, 'role', 'director'))
            when 'studio'   then d.studios @> jsonb_build_array(jsonb_build_object('id', s.tmdb_id))
            else exists (select 1 from jsonb_array_elements(d.actors) with ordinality as a(person, position)
                         where a.position <= 5 and (a.person ->> 'id')::integer = s.tmdb_id)
        end
        where d.tmdb_id = any (added)
        order by f.release_date, d.tmdb_id, s.universe_id
    loop
        if public.catalog_fill_place(pair.universe_id, pair.tmdb_id) then
            filed := filed + 1;
        end if;
    end loop;

    -- Zařazené: admin panel je už neprochází a studia je nenavrhnou
    update public.films set filed_at = now() where tmdb_id = any (added);
    update public.catalog_fill
    set last_added = cardinality(added),
        last_error = (select max(r ->> 'reason') from jsonb_array_elements(p_results) r where r ->> 'status' = 'failed')
    where id = 1;
    return filed;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Plánovač
-- ---------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Adresa i klíč jsou veřejné (stejné jako ve web/js/config.js)
create or replace function public.run_catalog_fill()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    -- Po doběhnutí volat funkci jen kvůli chystaným filmům, ne každých 10 minut naprázdno
    if exists (
        select 1 from public.catalog_fill c
        where c.running
           or (c.finished_at is not null and (
                  c.upcoming_scan_at is null or c.upcoming_scan_at < now() - interval '7 days'
                  or exists (select 1 from public.catalog_fill_sources s where s.upcoming and not s.done)
                  or exists (select 1 from public.catalog_fill_queue q
                             join public.catalog_fill_sources s on s.source = q.source and s.upcoming
                             where q.status = 'waiting')))
    ) then
        perform net.http_post(
            url := 'https://vvnexfdnfvwbwluazwoo.supabase.co/functions/v1/tmdb?action=fill',
            headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_ECIGAmDLE3Fj8FNTnx0mgw_P1dEBspM"}'::jsonb,
            body := '{}'::jsonb,
            timeout_milliseconds := 120000
        );
    end if;
    begin
        delete from cron.job_run_details d
        using cron.job j
        where j.jobid = d.jobid and j.jobname = 'catalog-fill' and d.end_time < now() - interval '3 days';
    exception when others then
        raise warning 'cron cleanup: %', sqlerrm;
    end;
end;
$$;

-- Každých 10 minut mimo celou hodinu; stejný název úlohy = opakované spuštění ji jen přepíše
select cron.schedule('catalog-fill', '4-59/10 * * * *', 'select public.run_catalog_fill()');

-- ---------------------------------------------------------------------
-- 5. Admin panel
-- ---------------------------------------------------------------------

-- Stav, počty podle zdroje a naposledy přidané filmy (p_query = hledání v názvu)
create or replace function public.catalog_fill_status(p_query text default '')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Administrators only' using errcode = '42501';
    end if;
    return (
        select jsonb_build_object(
            'running', c.running, 'target', c.target, 'started_at', c.started_at, 'finished_at', c.finished_at,
            'last_run_at', c.last_run_at, 'last_added', c.last_added, 'last_error', c.last_error,
            'total', (select count(*) from public.films),
            'added', (select count(*) from public.catalog_fill_queue q where q.status = 'added'),
            'films', (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from (
                select f.tmdb_id, f.title, f.release_date, f.poster_path
                from public.catalog_fill_queue q
                join public.films f on f.tmdb_id = q.tmdb_id
                where q.status = 'added'
                  and (coalesce(p_query, '') = '' or strpos(lower(f.title), lower(p_query)) > 0
                       or strpos(lower(coalesce(f.original_title, '')), lower(p_query)) > 0)
                order by q.decided_at desc, q.tmdb_id
                limit 30) r))
        from public.catalog_fill c where c.id = 1);
end;
$$;

-- Start / pozastavení; p_target = cíl (nejvýš 16 000), null = beze změny
create or replace function public.catalog_fill_control(p_running boolean, p_target integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Administrators only' using errcode = '42501';
    end if;
    if p_target not between 1 and 16000 then
        raise exception 'The target can be 16,000 movies at most' using errcode = '22023';
    end if;
    update public.catalog_fill
    set running = p_running,
        target = coalesce(p_target, target),
        started_at = case when p_running then coalesce(started_at, now()) else started_at end,
        finished_at = case when p_running or running then null else finished_at end
    where id = 1;
    insert into public.admin_log (admin_id, action, target, details)
    values (auth.uid(), case when p_running then 'fill-start' else 'fill-pause' end, null,
            jsonb_build_object('target', (select target from public.catalog_fill where id = 1)));
    if p_running then
        perform public.run_catalog_fill();                 -- první dávka hned, nečekat na plánovač
    end if;
end;
$$;

-- Vyřadí doplněný film z katalogu a zapamatuje si to. Jen film, který nikdo nepoužívá – smazání
-- by jinak vzalo lidem zhlédnutí, hodnocení i položky seznamů.
create or replace function public.catalog_fill_remove(p_tmdb_id integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_title text;
begin
    if not public.is_admin() then
        raise exception 'Administrators only' using errcode = '42501';
    end if;
    select f.title into v_title
    from public.films f
    join public.catalog_fill_queue q on q.tmdb_id = f.tmdb_id and q.status = 'added'
    where f.tmdb_id = p_tmdb_id
    for update of f;
    if v_title is null then
        return 'not-filled';
    end if;
    if exists (select 1 from public.universe_items x where x.tmdb_id = p_tmdb_id)
       or exists (select 1 from public.universes x where x.cover_tmdb_id = p_tmdb_id) then
        return 'in-collection';
    end if;
    if exists (select 1 from public.watches x where x.tmdb_id = p_tmdb_id)
       or exists (select 1 from public.ratings x where x.tmdb_id = p_tmdb_id)
       or exists (select 1 from public.watchlist x where x.tmdb_id = p_tmdb_id)
       or exists (select 1 from public.film_favorites x where x.tmdb_id = p_tmdb_id)
       or exists (select 1 from public.list_items x where x.tmdb_id = p_tmdb_id) then
        return 'in-use';
    end if;
    delete from public.films where tmdb_id = p_tmdb_id;
    update public.catalog_fill_queue set status = 'removed', decided_at = now() where tmdb_id = p_tmdb_id;
    insert into public.admin_log (admin_id, action, target, details)
    values (auth.uid(), 'fill-remove', left(v_title, 200), jsonb_build_object('tmdb_id', p_tmdb_id));
    return 'removed';
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Práva
-- ---------------------------------------------------------------------
revoke execute on function public.catalog_fill_active(boolean)                     from public, anon, authenticated;
revoke execute on function public.catalog_fill_claim()                             from public, anon, authenticated;
revoke execute on function public.catalog_fill_found(text, integer, integer, jsonb) from public, anon, authenticated;
revoke execute on function public.catalog_fill_next(integer, boolean)              from public, anon, authenticated;
revoke execute on function public.catalog_fill_place(bigint, integer)              from public, anon, authenticated;
revoke execute on function public.catalog_fill_save(jsonb)                         from public, anon, authenticated;
revoke execute on function public.run_catalog_fill()                               from public, anon, authenticated;
grant execute on function public.catalog_fill_claim()                              to service_role;
grant execute on function public.catalog_fill_found(text, integer, integer, jsonb) to service_role;
grant execute on function public.catalog_fill_next(integer, boolean)               to service_role;
grant execute on function public.catalog_fill_save(jsonb)                          to service_role;

revoke execute on function public.catalog_fill_status(text)              from public, anon;
revoke execute on function public.catalog_fill_control(boolean, integer) from public, anon;
revoke execute on function public.catalog_fill_remove(integer)           from public, anon;
grant execute on function public.catalog_fill_status(text)               to authenticated;
grant execute on function public.catalog_fill_control(boolean, integer)  to authenticated;
grant execute on function public.catalog_fill_remove(integer)            to authenticated;

notify pgrst, 'reload schema';
