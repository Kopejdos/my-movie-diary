// Barva aktuálního univerza (výpočty kontrastu jsou od V4.9.1 v colors.js).
// Režim, styl a pevná barva akcentu jsou od V4.0 v settings.js.

import { fillFor, inkFor } from "./colors.js";
import { getSettings, onSettingsChange, resolvedMode } from "./settings.js";

export { fillFor, inkFor };

/** Aktuálně zobrazený režim ("light" / "dark") – pro CAPTCHA a podobně. */
export function currentTheme() {
    return resolvedMode();
}

/** Nastaví prvku barvu univerza: --u, --u-fill (pozadí tlačítek) a --u-ink (text na něm). */
export function applyUniverseColor(element, color) {
    const fill = fillFor(color);
    element.style.setProperty("--u", color);
    element.style.setProperty("--u-fill", fill);
    element.style.setProperty("--u-ink", inkFor(fill));
}

let pageColor = null;        // barva kolekce na aktuální stránce (i když se právě nepoužívá)

/**
 * Nastaví barvu univerza pro celou stránku (null = výchozí akcent).
 * S pevnou barvou v nastavení (V4.0) se barva kolekce nepoužije – stránka zůstane v akcentu.
 */
export function setAccent(color) {
    pageColor = color;
    const root = document.documentElement.style;
    if (color && getSettings().accent === "collection") {
        applyUniverseColor(document.documentElement, color);
    } else {
        root.removeProperty("--u");
        root.removeProperty("--u-fill");
        root.removeProperty("--u-ink");
    }
}

// Přepnutí mezi barvou kolekce a pevnou barvou se projeví hned i na otevřené stránce
onSettingsChange(() => setAccent(pageColor));
