// Nastavení vzhledu (V4.0) – uložené v prohlížeči, platí hned bez obnovení stránky.
//   mode     dark (výchozí od V4.9) / light / system (podle systému, mění se s ním)
//   style    modern (výchozí) / paper (style.css) / simple / theater / party (themes.css, V4.9)
//   accent   collection (barva podle kolekce, výchozí) / pevná barva (brass, pink…) / custom (vlastní – V4.9.1)
//   customAccent  vlastní barva #rrggbb, jak ji uživatel vybral; čitelnou verzi dopočítá readableAccent()
//   density  comfortable / compact (menší karty a řádky filmů)
//   motion   system (podle systému) / reduce (bez animací)
//   language auto (podle prohlížeče) / en / cs / de / es / uk – čte ho texts.js při startu (V4.2)
// Na <html> se zapisují jako data-theme (vyřešený režim), data-style, data-accent, data-density
// a data-motion; styly v style.css podle nich přepínají barvy. Stejné čtení dělá i krátký skript
// v <head> index.html, aby stránka při startu neproblikla.

import { normalizeHex, readableAccent } from "./colors.js";

const STORAGE_KEY = "mmd-settings";
const SHOWN_ACCENT_KEY = "mmd-accent";      // vlastní barva po úpravě – skript v <head> ji použije hned při startu
const OLD_THEME_KEY = "mmd-theme";          // do V3.6 jen světlý / tmavý režim

export const SETTING_OPTIONS = {
    mode: ["system", "light", "dark"],
    style: ["simple", "modern", "paper", "theater", "party"],
    accent: ["collection", "brass", "yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "lime", "silver", "custom"],
    density: ["comfortable", "compact"],
    motion: ["system", "reduce"],
    language: ["auto", "en", "cs", "de", "es", "uk"],     // V4.2 – změna znovu načte aplikaci
};

export const DEFAULT_SETTINGS = {
    mode: "dark", style: "modern", accent: "collection", density: "comfortable", motion: "system", language: "auto",
    customAccent: "#ff7a45",
};

const listeners = new Set();
const systemLight = window.matchMedia("(prefers-color-scheme: light)");
let settings = load();

/** Načte uložené nastavení (neplatné hodnoty nahradí výchozími). */
function load() {
    let stored = {};
    try {
        stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") ?? {};
        // Převzít volbu režimu ze starého přepínače ☾ / ☀
        const oldTheme = localStorage.getItem(OLD_THEME_KEY);
        if (!stored.mode && (oldTheme === "light" || oldTheme === "dark")) stored.mode = oldTheme;
    } catch {
        // soukromé okno / poškozený záznam – výchozí nastavení
    }
    return sanitize(stored);
}

function sanitize(values) {
    const clean = { ...DEFAULT_SETTINGS };
    for (const [key, options] of Object.entries(SETTING_OPTIONS)) {
        if (options.includes(values?.[key])) clean[key] = values[key];
    }
    clean.customAccent = normalizeHex(values?.customAccent) ?? clean.customAccent;
    return clean;
}

/** Aktuální nastavení (kopie). */
export function getSettings() {
    return { ...settings };
}

/** Režim, který se právě zobrazuje ("light" / "dark"). */
export function resolvedMode() {
    if (settings.mode === "light" || settings.mode === "dark") return settings.mode;
    return systemLight.matches ? "light" : "dark";
}

/** Změní jednu volbu, uloží ji a hned použije. */
export function setSetting(key, value) {
    if (key === "customAccent") value = normalizeHex(value);
    const valid = key === "customAccent" ? value !== null : SETTING_OPTIONS[key]?.includes(value);
    if (!valid || settings[key] === value) return;
    settings = { ...settings, [key]: value };
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        localStorage.removeItem(OLD_THEME_KEY);
    } catch {
        // bez úložiště platí volba jen do zavření stránky
    }
    applySettings();
    for (const listener of listeners) listener(getSettings());
}

/** Zavolá funkci po každé změně nastavení. Vrací funkci pro odhlášení. */
export function onSettingsChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Vlastní barva (V4.9.1): na <html> zapíše verzi čitelnou na pozadí aktuálního vzhledu a režimu. */
function applyCustomAccent(root) {
    const names = ["--accent", "--accent-strong", "--accent-ink"];
    const custom = settings.accent === "custom";
    let values = null;
    if (custom) {
        const styles = getComputedStyle(root);
        const backgrounds = ["--bg", "--panel", "--bg-deep"].map((name) => styles.getPropertyValue(name));
        const { accent, strong, ink } = readableAccent(settings.customAccent, backgrounds, resolvedMode() === "light");
        values = [accent, strong, ink];
    }
    names.forEach((name, i) => (values ? root.style.setProperty(name, values[i]) : root.style.removeProperty(name)));
    try {
        if (values) localStorage.setItem(SHOWN_ACCENT_KEY, JSON.stringify(values));
        else localStorage.removeItem(SHOWN_ACCENT_KEY);
    } catch {
        // bez úložiště se barva použije až po načtení aplikace
    }
}

/** Zapíše nastavení na <html> a obarví lištu prohlížeče (theme-color). */
export function applySettings() {
    const root = document.documentElement;
    root.dataset.theme = resolvedMode();
    root.dataset.style = settings.style;
    root.dataset.accent = settings.accent;
    root.dataset.density = settings.density;
    root.dataset.motion = settings.motion;
    applyCustomAccent(root);
    const background = getComputedStyle(root).getPropertyValue("--bg").trim();
    if (background) {
        document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", background));
    }
}

// Režim „System“ sleduje změnu v systému (např. večerní přepnutí na tmavý)
systemLight.addEventListener?.("change", () => {
    if (settings.mode !== "system") return;
    applySettings();
    for (const listener of listeners) listener(getSettings());
});

applySettings();
