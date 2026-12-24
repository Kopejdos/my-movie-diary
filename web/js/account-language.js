// Jazyk uložený u účtu (V4.4.6.2) – šablony e-mailů v Supabase podle něj vyberou text (.Data.lang).
// Web sám se jím neřídí, ten čte jazyk z nastavení v prohlížeči (texts.js).

import { supabase } from "./supabase.js";
import { LANG } from "./texts.js";

const CHANGED_KEY = "mmd-language-changed";

/**
 * Poznamená, že si uživatel v Settings vybral jazyk. Stránka se hned potom načte znovu a požadavek
 * by se mohl přerušit, proto se jazyk uloží až po načtení (syncAccountLanguage).
 */
export function markLanguageChanged() {
    try {
        localStorage.setItem(CHANGED_KEY, "1");
    } catch {
        // bez úložiště se neuloží ani samotná volba jazyka
    }
}

/**
 * Uloží jazyk webu k účtu: po změně v Settings a u starších účtů, které ho ještě nemají.
 * Jinak uložený jazyk nemění – na jiném zařízení může být web v jiném jazyce.
 */
export async function syncAccountLanguage(user) {
    if (!user) return;
    const saved = user.user_metadata?.lang;
    if (saved && !languageChanged()) return;
    if (saved !== LANG) {
        const { error } = await supabase.auth.updateUser({ data: { lang: LANG } });
        if (error) return;          // zkusí se znovu při dalším otevření webu
    }
    clearLanguageChanged();
}

function languageChanged() {
    try {
        return localStorage.getItem(CHANGED_KEY) !== null;
    } catch {
        return false;
    }
}

function clearLanguageChanged() {
    try {
        localStorage.removeItem(CHANGED_KEY);
    } catch {
        // bez úložiště není co mazat
    }
}
