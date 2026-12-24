// Čitelnost vzhledů (V4.9): kontrast textu a tlačítek podle WCAG AA ve všech kombinacích
// vzhled × světlý / tmavý × barva akcentu. Barvy se čtou přímo z CSS (pravidla :root…), takže
// test hlídá skutečné hodnoty, ne jejich opis.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const { SETTING_OPTIONS } = await import(web("settings.js"));
const { readableAccent } = await import(web("colors.js"));
const read = (name) => readFile(new URL(`../web/css/${name}`, import.meta.url), "utf8").catch(() => "");
const css = (await read("style.css") + await read("themes.css")).replace(/\/\*[\s\S]*?\*\//g, "");

/** Pravidla nejvyšší úrovně, která platí přímo pro :root (bez @media a potomků). */
const rules = [];
for (let i = 0, depth = 0, start = 0, open = 0; i < css.length; i++) {
    if (css[i] === "{" && depth++ === 0) open = i;
    if (css[i] === "}" && --depth === 0) {
        const selectors = css.slice(start, open).trim().split(/,(?![^(]*\))/).map((s) => s.trim());
        for (const selector of selectors) {
            if (/^:root[^\s>+~]*$/.test(selector) && !/:not|::/.test(selector)) rules.push({ selector, body: css.slice(open + 1, i) });
        }
        start = i + 1;
    }
}

/** Hodnoty proměnných pro danou kombinaci – stejná pravidla přednosti jako v prohlížeči. */
function variables(state) {
    const found = {};
    rules.forEach(({ selector, body }, order) => {
        const conditions = [...selector.matchAll(/\[data-([a-z]+)="([^"]+)"\]/g)];
        if (!conditions.every(([, name, value]) => state[name] === value)) return;
        const weight = [...selector.replace(/:where\([^)]*\)/g, "").matchAll(/\[/g)].length;
        for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
            const old = found[name];
            if (!old || weight > old.weight || (weight === old.weight && order > old.order)) found[name] = { value: value.trim(), weight, order };
        }
    });
    const resolve = (name) => {
        const value = found[name]?.value;
        const link = value?.match(/^var\((--[\w-]+)\)$/);
        return link ? resolve(link[1]) : value;
    };
    return resolve;
}

function contrast(a, b) {
    const lum = (hex) => {
        const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

// [text, pozadí]; proměnné navíc má jen některý vzhled – chybějící dvojice se přeskočí
const PAIRS = [
    ...["--text", "--heading", "--muted", "--accent", "--gold"].flatMap((ink) => [[ink, "--bg"], [ink, "--panel"]]),
    ["--muted", "--bg-deep"], ["--accent", "--bg-deep"], ["--danger", "--panel"], ["--success", "--panel"],
    ["--accent-ink", "--accent"], ["--accent-ink", "--accent-strong"], ["--btn-ink", "--btn"], ["--btn-ink", "--btn-strong"],
    ["--velvet-heading", "--velvet"], ["--velvet-muted", "--velvet"], ["--velvet-gold", "--velvet"], ["--velvet-muted", "--velvet-panel"],
    ...[1, 2, 3, 4, 5, 6].map((n) => ["--party-ink", `--party-${n}`]),
];
const REQUIRED = ["--text", "--heading", "--muted", "--accent", "--accent-ink", "--btn", "--btn-ink", "--bg", "--panel"];

for (const style of SETTING_OPTIONS.style) {
    for (const theme of ["light", "dark"]) {
        test(`${style} / ${theme}: text a tlačítka mají kontrast aspoň 4,5 : 1`, () => {
            for (const accent of SETTING_OPTIONS.accent) {
                const value = variables({ style, theme, accent });
                for (const name of REQUIRED) assert.match(value(name) ?? "", /^#[0-9a-f]{6}$/i, `${name} (${accent})`);
                for (const [ink, background] of PAIRS) {
                    if (!value(ink) || !value(background)) continue;
                    const ratio = contrast(value(ink), value(background));
                    assert.ok(ratio >= 4.5, `${accent}: ${ink} ${value(ink)} na ${background} ${value(background)} má jen ${ratio.toFixed(2)}`);
                }
            }
        });
    }
}

test("každý vzhled má ve světlém a tmavém režimu jiné pozadí", () => {
    const seen = new Set();
    for (const style of SETTING_OPTIONS.style) for (const theme of ["light", "dark"]) seen.add(variables({ style, theme, accent: "collection" })("--bg"));
    assert.equal(seen.size, 10);
});

test("pevná mosazná barva je mosazná v každém vzhledu", () => {
    for (const style of SETTING_OPTIONS.style) {
        assert.equal(variables({ style, theme: "dark", accent: "brass" })("--accent"), "#d4a75a", style);
        assert.equal(variables({ style, theme: "light", accent: "brass" })("--accent"), "#825a1c", style);
    }
});

test("vlastní barva (V4.9.1) je po úpravě čitelná v každém vzhledu", () => {
    const steps = ["00", "33", "66", "80", "99", "cc", "ff"];
    const colors = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));
    for (const style of SETTING_OPTIONS.style) {
        for (const theme of ["light", "dark"]) {
            const value = variables({ style, theme, accent: "custom" });
            const backgrounds = ["--bg", "--panel", "--bg-deep"].map(value);
            for (const color of colors) {
                const { accent, strong, ink } = readableAccent(color, backgrounds, theme === "light");
                for (const background of backgrounds) assert.ok(contrast(accent, background) >= 4.5, `${style}/${theme} ${color} → ${accent} na ${background}`);
                assert.ok(contrast(ink, accent) >= 4.5, `${style}/${theme} ${color}: písmo na tlačítku`);
                assert.ok(contrast(ink, strong) >= 4.5, `${style}/${theme} ${color}: písmo na tlačítku po najetí`);
            }
        }
    }
});

test("vlastní barva, která je čitelná, se nemění", () => {
    assert.equal(readableAccent("#ffff00", ["#12161c", "#1a1f26"], false).accent, "#ffff00");
    assert.equal(readableAccent("#101060", ["#f1ebe0", "#fffaf2"], true).accent, "#101060");
    assert.equal(readableAccent("#ff0001", [], false).accent, "#ff0001");      // bez známého pozadí
});
