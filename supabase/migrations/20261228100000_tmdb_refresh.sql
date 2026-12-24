-- =====================================================================
-- My Movie Diary – obnova dat z TMDB (fáze 53 – V4.10)
--
-- Podmínky TMDB (oddíl 1.C) zakazují mít údaje uložené déle než 6 měsíců bez obnovení.
-- Každou hodinu proto databáze (pg_cron + pg_net) zavolá Edge Function tmdb, akci refresh:
-- ta obnoví až 20 filmů, které jsou na řadě – 40 dní od poslední obnovy, chystané po 7 dnech.
-- Zvládne tak až 480 filmů denně; když není co obnovovat, neudělá nic.
-- Nezávisí na GitHubu – jeho plánované úlohy se po 60 dnech bez commitu vypnou.
--
-- Stejně se obnovují názvy a plakáty filmů mimo katalog (požadavky, nabídky nových dílů).
--
-- Skript jde spustit opakovaně.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Sloupce
-- ---------------------------------------------------------------------
alter table public.films
    add column if not exists refresh_checked_at timestamptz,
    add column if not exists tmdb_missing_at    timestamptz;

comment on column public.films.refresh_checked_at is 'Poslední pokus o obnovu z TMDB (V4.10); stáří údajů říká updated_at';
comment on column public.films.tmdb_missing_at is 'Od kdy film na TMDB není (V4.10) – nic se nemaže, ukáže se v admin panelu';

-- Kdy se naposledy obnovily údaje filmu mimo katalog (stávající řádky = kdy vznikly)
do $$
begin
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'film_request_items' and column_name = 'refreshed_at') then
        alter table public.film_request_items add column refreshed_at timestamptz not null default now();
        update public.film_request_items i set refreshed_at = r.created_at
        from public.film_requests r where r.id = i.request_id;
    end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'series_updates' and column_name = 'refreshed_at') then
        alter table public.series_updates add column refreshed_at timestamptz not null default now();
        update public.series_updates set refreshed_at = found_at;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Co je na řadě (volá jen Edge Function)
-- ---------------------------------------------------------------------
create or replace function public.tmdb_refresh_due(p_limit integer default 20)
returns table (tmdb_id integer, in_catalog boolean)
language sql
stable
security definer
set search_path = ''
as $$
    with stored as (
        select f.tmdb_id, true as in_catalog,
               greatest(f.updated_at, f.refresh_checked_at) as refreshed_at,
               f.release_date is null or f.release_date > current_date as upcoming
        from public.films f
        union all
        select o.tmdb_id, false, min(o.refreshed_at), false
        from (
            select i.tmdb_id, i.refreshed_at from public.film_request_items i
            union all
            select s.tmdb_id, s.refreshed_at from public.series_updates s
        ) o
        where not exists (select 1 from public.films f where f.tmdb_id = o.tmdb_id)
        group by o.tmdb_id
    )
    select s.tmdb_id, s.in_catalog
    from stored s
    where s.refreshed_at < now() - case when s.upcoming then interval '7 days' else interval '40 days' end
    order by s.refreshed_at
    limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- Film z katalogu: stejné údaje přepíše i v požadavcích a v nabídkách nových dílů
create or replace function public.tmdb_refresh_copies(p_ids integer[])
returns void
language sql
security definer
set search_path = ''
as $$
    update public.film_request_items i
    set title = f.title, release_date = f.release_date, poster_path = f.poster_path, refreshed_at = now()
    from public.films f
    where f.tmdb_id = i.tmdb_id and i.tmdb_id = any (p_ids);

    update public.series_updates s
    set title = f.title, release_date = f.release_date, poster_path = f.poster_path, refreshed_at = now()
    from public.films f
    where f.tmdb_id = s.tmdb_id and s.tmdb_id = any (p_ids);
$$;

revoke execute on function public.tmdb_refresh_due(integer) from public, anon, authenticated;
revoke execute on function public.tmdb_refresh_copies(integer[]) from public, anon, authenticated;
grant execute on function public.tmdb_refresh_due(integer) to service_role;
grant execute on function public.tmdb_refresh_copies(integer[]) to service_role;

-- ---------------------------------------------------------------------
-- 3. Plánovač v databázi
-- ---------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Adresa i klíč jsou veřejné (stejné jako ve web/js/config.js)
create or replace function public.run_tmdb_refresh()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform net.http_post(
        url := 'https://vvnexfdnfvwbwluazwoo.supabase.co/functions/v1/tmdb?action=refresh',
        headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_ECIGAmDLE3Fj8FNTnx0mgw_P1dEBspM"}'::jsonb,
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
    );
    -- záznamy plánovače se samy nemažou; chyba úklidu nesmí zrušit obnovu
    begin
        delete from cron.job_run_details d
        using cron.job j
        where j.jobid = d.jobid and j.jobname = 'tmdb-refresh' and d.end_time < now() - interval '14 days';
    exception when others then
        raise warning 'cron cleanup: %', sqlerrm;
    end;
end;
$$;

revoke execute on function public.run_tmdb_refresh() from public, anon, authenticated;

-- Každou hodinu ve 23. minutě; stejný název úlohy = opakované spuštění ji jen přepíše
select cron.schedule('tmdb-refresh', '23 * * * *', 'select public.run_tmdb_refresh()');

notify pgrst, 'reload schema';
