// Nastavení vzhledu (V4.0): výchozí hodnoty, neplatné volby, zápis na <html>.
import { web } from "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { getSettings, setSetting, onSettingsChange, DEFAULT_SETTINGS, SETTING_OPTIONS } = await import(web("settings.js"));

test("bez uloženého nastavení platí výchozí", () => {
    assert.deepEqual(getSettings(), DEFAULT_SETTINGS);
    assert.equal(document.documentElement.dataset.style, "modern");
    assert.equal(document.documentElement.dataset.accent, "collection");
});

test("každá výchozí hodnota je mezi povolenými volbami", () => {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        if (key === "customAccent") continue;          // libovolná barva #rrggbb (V4.9.1)
        assert.ok(SETTING_OPTIONS[key].includes(value), key);
    }
});

test("změna se zapíše na <html> a ohlásí posluchačům", () => {
    const seen = [];
    const stop = onSettingsChange((s) => seen.push(s.style));
    setSetting("style", "paper");
    setSetting("mode", "light");
    stop();
    assert.equal(document.documentElement.dataset.style, "paper");
    assert.equal(document.documentElement.dataset.theme, "light");
    assert.deepEqual(seen, ["paper", "paper"]);
});

test("neplatná volba se ignoruje", () => {
    const before = getSettings();
    setSetting("accent", "rainbow");
    setSetting("nesmysl", "x");
    assert.deepEqual(getSettings(), before);
});

// ---------------------------------------------------------------------
// V4.9 – pět vzhledů, výchozí tmavý režim
// ---------------------------------------------------------------------
test("vzhledů je pět a jdou v domluveném pořadí", () => {
    assert.deepEqual(SETTING_OPTIONS.style, ["simple", "modern", "paper", "theater", "party"]);
});

test("výchozí je Modern v tmavém režimu", () => {
    assert.equal(DEFAULT_SETTINGS.style, "modern");
    assert.equal(DEFAULT_SETTINGS.mode, "dark");
});

test("každý vzhled má název v překladech", async () => {
    const { default: en } = await import(web("i18n/en.js")).then((m) => ({ default: m.default ?? Object.values(m)[0] }));
    for (const style of SETTING_OPTIONS.style) assert.ok(en[`settingsStyle_${style}`], style);
});

// ---------------------------------------------------------------------
// V4.9.1 – vlastní barva
// ---------------------------------------------------------------------
test("vlastní barva přijme jen platný kód a sjednotí jeho zápis", () => {
    setSetting("customAccent", "#FF0001");
    assert.equal(getSettings().customAccent, "#ff0001");
    setSetting("customAccent", "0af");
    assert.equal(getSettings().customAccent, "#00aaff");
    for (const wrong of ["", "#12", "červená", "#gggggg", "red;}", null]) setSetting("customAccent", wrong);
    assert.equal(getSettings().customAccent, "#00aaff");
});

test("každá barva má název v překladech", async () => {
    const { default: en } = await import(web("i18n/en.js")).then((m) => ({ default: m.default ?? Object.values(m)[0] }));
    for (const accent of SETTING_OPTIONS.accent) assert.ok(en[`settingsAccent_${accent}`], accent);
});
