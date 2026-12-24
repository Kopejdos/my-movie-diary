-- =====================================================================
-- My Movie Diary – chystané filmy bez stropu (doplněk V4.12.2)
-- Spouští se jednou v Supabase → SQL Editor. Jde spustit i opakovaně a za běhu doplňování.
--
-- Strop 16 000 platí jen pro hromadné doplnění. Týdenní doplňování nově oznámených filmů
-- (Coming soon) po něm pokračuje bez omezení – dřív by se na 16 000 zastavilo taky.
-- Mění se jen funkce catalog_fill_claim; stav, cíl ani fronta se nezmění.
-- =====================================================================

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
    return jsonb_build_object('run', true, 'limit', case when upcoming_only then 20 else least(20, state.target - total) end,
                              'upcoming_only', upcoming_only, 'scan', coalesce(scan, '[]'::jsonb));
end;
$$;

revoke execute on function public.catalog_fill_claim() from public, anon, authenticated;
grant execute on function public.catalog_fill_claim()  to service_role;

notify pgrst, 'reload schema';
