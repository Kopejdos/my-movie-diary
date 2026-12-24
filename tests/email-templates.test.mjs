// E-maily v jazyce uživatele (V4.4.6.2): šablony a předměty v supabase/templates/, které se ručně
// vkládají do Supabase.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { renderTemplate } from "./email-template.mjs";

const read = (file) => readFile(new URL(`../supabase/templates/${file}`, import.meta.url), "utf8");
const data = (lang, username = "Tester") => ({
    ConfirmationURL: "https://example.com/verify", Email: "old@example.com", NewEmail: "new@example.com",
    OldEmail: "old@example.com",
    Data: { username, lang },
});
const visible = (html) => html.replace(/<\/?strong>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

const HEADINGS = {
    "confirm-signup": {
        en: "Welcome to your movie diary", cs: "Vítej ve svém filmovém deníku", de: "Willkommen in deinem Filmtagebuch",
        es: "Te damos la bienvenida a tu diario de cine", uk: "Вітаємо у твоєму кінощоденнику",
    },
    "reset-password": {
        en: "Reset your password", cs: "Obnovení hesla", de: "Passwort zurücksetzen",
        es: "Restablecer contraseña", uk: "Скинути пароль",
    },
    "change-email": {
        en: "Confirm your new email address", cs: "Potvrď novou e-mailovou adresu", de: "Bestätige deine neue E-Mail-Adresse",
        es: "Confirma tu nueva dirección de correo", uk: "Підтвердь нову адресу email",
    },
    "email-changed": {
        en: "Your email address was changed", cs: "Tvoje e-mailová adresa byla změněna", de: "Deine E-Mail-Adresse wurde geändert",
        es: "Tu dirección de correo ha cambiado", uk: "Твою адресу email змінено",
    },
};
const SUBJECTS = {
    "confirm-signup": {
        en: "Confirm your email", cs: "Potvrď svůj e-mail", de: "E-Mail bestätigen",
        es: "Confirma tu correo", uk: "Підтвердь свій email",
    },
    "reset-password": HEADINGS["reset-password"],
    "change-email": {
        en: "Confirm your new email", cs: "Potvrď nový e-mail", de: "Neue E-Mail bestätigen",
        es: "Confirma tu nuevo correo", uk: "Підтвердь новий email",
    },
    "email-changed": {
        en: "Your email was changed", cs: "Tvůj e-mail byl změněn", de: "Deine E-Mail wurde geändert",
        es: "Tu correo ha cambiado", uk: "Твій email змінено",
    },
};

for (const name of Object.keys(HEADINGS)) {
    const body = await read(`${name}.html`);
    const subject = (await read(`${name}.subject.txt`).catch(() => "")).trimEnd();

    for (const lang of ["en", "cs", "de", "es", "uk"]) {
        test(`${name}: ${lang} – nadpis, předmět, jazyk stránky a odkaz`, () => {
            const html = renderTemplate(body, data(lang));
            assert.ok(html.startsWith("<!DOCTYPE html>"), "začátek");
            assert.ok(html.includes(`<html lang="${lang}">`), "jazyk stránky");
            assert.ok(html.includes(HEADINGS[name][lang]), "nadpis");
            // Oznámení na starou adresu nic nepotvrzuje, odkaz nemá
            assert.equal(html.includes('href="https://example.com/verify"'), name !== "email-changed", "odkaz");
            assert.equal(renderTemplate(subject, data(lang)), `${SUBJECTS[name][lang]} – My Movie Diary`);
        });

        if (lang === "en") continue;
        test(`${name}: ${lang} – žádný text nezůstal anglicky`, () => {
            const texts = (code) => renderTemplate(body, data(code)).split(/<[^>]*>/)
                .map((text) => text.trim()).filter((text) => /[a-z]{3}/i.test(text));
            const shared = ["My Movie", "Diary", "My Movie Diary", "old@example.com", "new@example.com",
                "https://example.com/verify", "mymoviediary.support@gmail.com"];
            const english = new Set(texts("en"));
            assert.deepEqual(texts(lang).filter((text) => english.has(text) && !shared.includes(text)), []);
        });
    }

    test(`${name}: účet bez jazyka nebo s neznámým jazykem dostane angličtinu`, () => {
        for (const lang of [undefined, "fr", 5]) {
            assert.equal(renderTemplate(body, data(lang)), renderTemplate(body, data("en")));
            assert.equal(renderTemplate(subject, data(lang)), `${SUBJECTS[name].en} – My Movie Diary`);
        }
    });

    test(`${name}: oslovení s nickem i bez něj`, () => {
        assert.ok(visible(renderTemplate(body, data("cs"))).includes(" Ahoj Tester, "));
        assert.ok(visible(renderTemplate(body, data("cs", ""))).includes(" Ahoj, "));
        assert.ok(visible(renderTemplate(body, data("uk"))).includes(" Привіт, Tester! "));
        assert.ok(visible(renderTemplate(body, data("uk", ""))).includes(" Привіт! "));
    });

    test(`${name}: předmět je na jednom řádku a má nejvýš 255 znaků (limit Supabase)`, () => {
        assert.ok(subject.length > 0 && subject.length <= 255, `${subject.length} znaků`);
        assert.ok(!subject.includes("\n"));
    });
}

test("change-email: stará i nová adresa jsou v textu ve všech jazycích", async () => {
    const body = await read("change-email.html");
    for (const lang of ["en", "cs", "de", "es", "uk"]) {
        const text = visible(renderTemplate(body, data(lang)));
        const from = text.indexOf(" old@example.com ");
        assert.ok(from > 0 && from < text.indexOf(" new@example.com"), lang);
    }
});

test("email-changed: uvádí starou adresu a kontakt, novou adresu neprozradí", async () => {
    const body = await read("email-changed.html");
    for (const lang of ["en", "cs", "de", "es", "uk"]) {
        const html = renderTemplate(body, { ...data(lang), Email: "new@example.com" });
        assert.ok(html.includes("<strong>old@example.com</strong>"), lang);
        assert.ok(html.includes("mailto:mymoviediary.support@gmail.com"), lang);
        assert.ok(!html.includes("new@example.com"), lang);
    }
});
