-- =====================================================================
-- My Movie Diary – katalog uložený v prohlížeči (fáze 54 – V4.11)
--
-- Prohlížeč si pamatuje katalog (kolekce, jejich filmy, názvy v jazyce aplikace) rozdělený na malé
-- díly a u každého jeho otisk. Funkce catalog_sync dostane otisky, které prohlížeč má, a vrátí jen
-- díly, které se liší – běžně žádný nebo pár kB místo celého katalogu.
--
-- Otisky se počítají při dotazu z aktuálních dat. Nejsou potřeba triggery ani časy změn, takže se
-- pozná každá změna: import, admin panel, obnova z TMDB i ruční úprava v SQL Editoru.
--
-- Díly:  collections      kolekce s ID kategorií
--        categories       kategorie
--        texts            opravené názvy a popisy kolekcí v jazyce (collection_texts)
--        i0…i31           položky kolekcí podle universe_id
--        f0…f63           filmy podle tmdb_id, s názvem v jazyce
-- Položky a filmy jsou pole hodnot (ne objekty) – pořadí sloupců musí sedět s web/js/catalog-store.js.
--
-- Skript jde spustit opakovaně.
-- =====================================================================

create or replace function public.catalog_sync(p_lang text default 'en', p_have jsonb default '{}'::jsonb)
returns json
language sql
stable
set search_path = ''
as $$
    with have as materialized (
        select case when jsonb_typeof(p_have) = 'object' then p_have else '{}'::jsonb end as hashes
    ),
    titles as materialized (
        select x.key::integer as tmdb_id, x.value as title
        from jsonb_each_text(case when p_lang = 'en' then '{}'::jsonb else public.film_titles(p_lang) end) x
    ),
    parts as materialized (
        select 'collections' as key,
               (select coalesce(json_agg(json_build_object(
                        'id', u.id, 'slug', u.slug, 'name', u.name, 'description', u.description, 'color', u.color,
                        'kind', u.kind, 'sort_order', u.sort_order, 'cover_tmdb_id', u.cover_tmdb_id,
                        'category_ids', (select coalesce(json_agg(uc.category_id order by uc.category_id), '[]'::json)
                                         from public.universe_categories uc where uc.universe_id = u.id)
                    ) order by u.sort_order, u.id), '[]'::json)
                from public.universes u)::text as data
        union all
        select 'categories',
               (select coalesce(json_agg(json_build_object(
                        'id', c.id, 'slug', c.slug, 'name', c.name, 'color', c.color, 'sort_order', c.sort_order
                    ) order by c.sort_order, c.id), '[]'::json)
                from public.categories c)::text
        union all
        select 'texts', case when p_lang = 'en' then '{}' else public.collection_texts(p_lang)::text end
        union all
        select 'i' || (i.universe_id % 32),
               json_agg(json_build_array(i.id, i.universe_id, i.tmdb_id, i.release_order, i.story_order, i.group_label,
                                         i.franchise, i.label, i.is_optional, i.is_upcoming, i.note) order by i.id)::text
        from public.universe_items i
        group by i.universe_id % 32
        union all
        select 'f' || (f.tmdb_id % 64),
               json_agg(json_build_array(f.tmdb_id, f.title, f.original_title, f.release_date, f.runtime,
                                         f.poster_path, f.backdrop_path, t.title) order by f.tmdb_id)::text
        from public.films f
        left join titles t on t.tmdb_id = f.tmdb_id
        group by f.tmdb_id % 64
    ),
    hashed as materialized (
        select p.key, p.data, left(md5(p.data), 12) as hash from parts p
    )
    select json_build_object(
        'changed', (select coalesce(json_object_agg(h.key, json_build_object('hash', h.hash, 'data', h.data::json)), '{}'::json)
                    from hashed h
                    where h.hash is distinct from ((select hashes from have) ->> h.key)),
        'gone', (select coalesce(json_agg(k.key), '[]'::json)
                 from have, jsonb_object_keys(have.hashes) as k(key)
                 where not exists (select 1 from hashed h where h.key = k.key))
    );
$$;

comment on function public.catalog_sync(text, jsonb) is
    'Díly katalogu, které se liší od otisků v prohlížeči (V4.11) – viz web/js/catalog-store.js';

grant execute on function public.catalog_sync(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
