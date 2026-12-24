// Náhrada web/js/supabase.js pro testy – testované funkce databázi většinou nevolají,
// stačí, aby import prošel (skutečný klient by chtěl prohlížeč a síť).
// Test, který volání potřebuje (account-language), si do objektu doplní vlastní `auth`.
export const supabase = { auth: { onAuthStateChange() {} } };
export const launchUrl = new URL("https://example.com/");
