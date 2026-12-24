-- =====================================================================
-- My Movie Diary – kategorie Romance 💕 (V4.12.1)
-- Spouští se jednou v Supabase → SQL Editor. Jde spustit i opakovaně.
--
-- Nová kategorie pro romantické výběry z balíčku
-- supabase/packs/v4.12.1-christmas-romance-drama.json. Romantické komedie ji dostanou importem
-- (balíček ji doplní do seedu). Kategorie musí existovat dřív, než se balíček naimportuje –
-- import kolekci s neznámou kategorií odmítne.
-- =====================================================================

insert into public.categories (slug, name, color, sort_order) values
    ('romance', 'Romance', '#d946ef', 44)
on conflict (slug) do nothing;

notify pgrst, 'reload schema';
