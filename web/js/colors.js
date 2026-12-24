// Výpočty s barvami (V4.9.1, vytažené z theme.js) – kontrast podle WCAG, bez závislosti na stránce.

const DARK_INK = "#14181d";

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Sjednotí zápis barvy na #rrggbb (přijme i bez # a zkrácený); nesmysl = null. */
export function normalizeHex(value) {
    const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? "").trim());
    if (!match) return null;
    const digits = match[1].length === 3 ? [...match[1]].map((d) => d + d).join("") : match[1];
    return `#${digits.toLowerCase()}`;
}

/** Relativní jas barvy #rrggbb podle WCAG (0 = černá, 1 = bílá). */
function luminance(hex) {
    const [r, g, b] = toRgb(hex).map((value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrastní poměr dvou barev #rrggbb (1 až 21). */
export function contrast(a, b) {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
}

/** Smíchá barvu s bílou nebo černou; amount 0 = beze změny, 1 = čistá bílá / černá. */
function shift(hex, target, amount) {
    return toHex(toRgb(hex).map((c) => c + (target - c) * amount));
}

/**
 * Barva textu, která je čitelná na dané barvě (černá na světlé, bílá na tmavé).
 * Vybere tu s vyšším kontrastním poměrem (WCAG).
 */
export function inkFor(hex) {
    const color = normalizeHex(hex);
    if (!color) return DARK_INK;
    return contrast("#ffffff", color) >= contrast(DARK_INK, color) ? "#ffffff" : DARK_INK;
}

/**
 * Barva pozadí pro tlačítka v barvě univerza (V3.6.2). Některé barvy
 * (např. červená #e23636) nedají kontrast 4.5 : 1 ani s bílým, ani s černým
 * textem – takovou barvu po krocích ztmavíme, dokud bílý text nebude čitelný.
 */
export function fillFor(hex) {
    let color = normalizeHex(hex);
    if (!color) return hex;
    for (let step = 0; step < 40 && contrast(inkFor(color), color) < 4.5; step++) color = shift(color, 0, 0.04);
    return color;
}

/**
 * Vlastní barva z nastavení (V4.9.1) upravená tak, aby šla číst: ve světlém režimu se podle
 * potřeby ztmaví, v tmavém zesvětlí. Čitelná barva zůstane přesně taková, jakou si uživatel vybral.
 * @param {string} hex vybraná barva
 * @param {string[]} backgrounds pozadí, na kterých se barva používá jako text
 * @param {boolean} light světlý režim
 * @returns {{accent: string, strong: string, ink: string}} barva, její verze po najetí a písmo na ní
 */
export function readableAccent(hex, backgrounds, light) {
    const known = backgrounds.map(normalizeHex).filter(Boolean);
    const target = light ? 0 : 255;
    let accent = hex;
    if (known.length) {
        const readable = (color) => known.every((b) => contrast(color, b) >= 4.5) && contrast(inkFor(color), color) >= 4.5;
        for (let step = 1; step <= 50 && !readable(accent); step++) accent = shift(hex, target, step / 50);
    }
    return { accent, strong: shift(accent, target, 0.18), ink: inkFor(accent) };
}
