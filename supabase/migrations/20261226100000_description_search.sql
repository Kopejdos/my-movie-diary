-- V4.7 – hledání v popisech filmů
--
-- Popisy (films.overview anglicky, film_translations.overview v dalších jazycích) mají dohromady
-- několik megabajtů, do prohlížeče se proto nestahují – hledá v nich databáze.
--
--   • angličtina, němčina a španělština: vestavěné skloňování PostgreSQL (english, german, spanish),
--   • čeština a ukrajinština ho nemají → texty bez diakritiky a delším slovům dotazu se usekne
--     koncovka („divočina“ → „divoc…“ najde i „divočině“).
--
-- Hledají se slova, ne smysl. Film bez popisu v daném jazyce se hledá v anglickém popisu.
-- Skript jde spustit opakovaně.

-- ---------------------------------------------------------------------
-- Text bez diakritiky a velkých písmen – stejně jako normalize() ve web/js/search.js
-- ---------------------------------------------------------------------
create or replace function public.search_plain(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
    select lower(regexp_replace(normalize(coalesce(p_text, ''), nfkd), '[\u0300-\u036f]', '', 'g'));
$$;

-- Slovo bez koncovky – stejné pravidlo jako stemOf() ve web/js/search.js
create or replace function public.search_stem(p_word text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
    select case
        when length(p_word) >= 8 then left(p_word, -3)
        when length(p_word) >= 6 then left(p_word, -2)
        when p_word ~ '^.{4}[aeiouyаеиоуяюіє]$' then left(p_word, -1)
        else p_word
    end;
$$;

-- ---------------------------------------------------------------------
-- Rejstříky (jen indexy, žádné nové sloupce)
-- ---------------------------------------------------------------------
create or replace function public.search_vector(p_lang text, p_text text)
returns tsvector
language sql
immutable
parallel safe
cost 1000          -- rozebrat text je drahé; bez toho databáze rejstřík obejde a projde všechny popisy
set search_path = ''
as $$
    select case p_lang
        when 'en' then to_tsvector('pg_catalog.english'::regconfig, coalesce(p_text, ''))
        when 'de' then to_tsvector('pg_catalog.german'::regconfig, coalesce(p_text, ''))
        when 'es' then to_tsvector('pg_catalog.spanish'::regconfig, coalesce(p_text, ''))
        else to_tsvector('pg_catalog.simple'::regconfig, public.search_plain(p_text))
    end;
$$;

create index if not exists films_overview_search_idx
    on public.films using gin (public.search_vector('en', overview));

create index if not exists film_translations_overview_search_idx
    on public.film_translations using gin (public.search_vector(lang, overview));

-- ---------------------------------------------------------------------
-- Dotaz: všechna slova musí v popisu být
-- ---------------------------------------------------------------------
create or replace function public.search_query(p_lang text, p_text text)
returns tsquery
language sql
immutable
parallel safe
set search_path = ''
as $$
    select case p_lang
        when 'en' then plainto_tsquery('pg_catalog.english'::regconfig, p_text)
        when 'de' then plainto_tsquery('pg_catalog.german'::regconfig, p_text)
        when 'es' then plainto_tsquery('pg_catalog.spanish'::regconfig, p_text)
        else (
            -- jen písmena a číslice → do to_tsquery se nedostane žádný operátor;
            -- předložky a spojky do dvou písmen a pár delších se vynechají
            select to_tsquery('pg_catalog.simple'::regconfig, string_agg(public.search_stem(w.word) || ':*', ' & '))
            from regexp_split_to_table(public.search_plain(p_text), '[^[:alnum:]]+') as w(word)
            where length(w.word) > 2
              and w.word <> all (array['pro', 'pod', 'nad', 'pred', 'pri', 'jak', 'jako', 'aby', 'ktery', 'ktera', 'ktere',
                                       'про', 'над', 'під', 'для', 'при', 'якии', 'яка', 'яке'])
        )
    end;
$$;

/*
 * Filmy podle slov v popisu, nejlepší shoda první. Vrací číslo filmu a popis, ve kterém se našla –
 * název, plakát a kolekce má web načtené. Běží s právy volajícího (popisy jsou veřejné).
 */
create or replace function public.search_descriptions(p_lang text, p_query text, p_limit integer default 40)
returns table (tmdb_id integer, overview text)
language plpgsql
stable
set search_path = ''
as $$
declare
    -- Dotazy předem v proměnných: jen tak databáze použije rejstřík (jinak projde všechny popisy)
    v_text text := left(btrim(coalesce(p_query, '')), 100);
    v_own tsquery;
    v_english tsquery;
begin
    if length(v_text) < 3 then
        return;
    end if;
    v_own := public.search_query(p_lang, v_text);
    v_english := public.search_query('en', v_text);

    return query
    with found as (
        select t.tmdb_id, t.overview, 1 as own_language, ts_rank(public.search_vector(t.lang, t.overview), v_own) as rank
        from public.film_translations t
        where p_lang <> 'en' and t.lang = p_lang
          and public.search_vector(t.lang, t.overview) @@ v_own
        union all
        select f.tmdb_id, f.overview, 0, ts_rank(public.search_vector('en', f.overview), v_english)
        from public.films f
        where public.search_vector('en', f.overview) @@ v_english
          and (p_lang = 'en' or not exists (
              select 1 from public.film_translations t
              where t.tmdb_id = f.tmdb_id and t.lang = p_lang and coalesce(t.overview, '') <> ''
          ))
    )
    select found.tmdb_id, found.overview
    from found
    order by found.own_language desc, found.rank desc, found.tmdb_id
    limit least(greatest(coalesce(p_limit, 40), 1), 100);
end;
$$;

revoke all on function public.search_descriptions(text, text, integer) from public;
grant execute on function public.search_descriptions(text, text, integer) to anon, authenticated;

notify pgrst, 'reload schema';
