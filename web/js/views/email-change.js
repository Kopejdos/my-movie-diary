// Karta „Change email“ v Settings (V4.4.6.3). Změna platí až po kliknutí na odkaz z nové schránky.
// Účet s heslem zadá současné heslo. Účet jen z Googlu má dva kroky: vysvětlení, že přihlášení
// přes Google zůstane, a pak nová adresa s prvním heslem.

import { getUser, hasPassword, passwordProblem, pendingEmail, refreshAccount, requestEmailChange } from "../auth.js";
import { createCaptcha, captchaErrorText } from "../captcha.js";
import { PASSWORD_MIN_LENGTH } from "../config.js";
import { h, mount, toast } from "../dom.js";
import { TEXTS, format } from "../texts.js";
import { field } from "./login.js";
import { passwordErrorText } from "./password.js";

const ERROR_TEXTS = { email_taken: "errorEmailTaken", email_invalid: "errorEmail" };

export function changeEmailCard() {
    const card = h("form", { class: "auth-form", novalidate: true });
    render(card, !hasPassword() && !pendingEmail());
    // Odkaz mohl uživatel otevřít na telefonu – zjistit, jestli změna ještě čeká
    if (pendingEmail()) {
        refreshAccount().then(() => {
            if (!pendingEmail() && card.isConnected) render(card, false);
        }).catch(() => { /* offline – zůstane poslední známý stav */ });
    }
    return card;
}

/** Vykreslí obsah karty; intro = první krok účtu z Googlu (jen vysvětlení). */
function render(card, intro) {
    const pending = pendingEmail();
    const heading = [
        h("h2", {}, TEXTS.changeEmailTitle),
        h("p", { class: "muted email-change__address" }, format("changeEmailCurrent", getUser()?.email ?? "")),
        pending ? h("p", { class: "notice email-change__address", role: "status" }, format("changeEmailPending", pending)) : null,
    ];
    if (intro) {
        card.onsubmit = (event) => {
            event.preventDefault();
            render(card, false);
            card.querySelector("input")?.focus();
        };
        mount(card, heading,
            h("p", {}, TEXTS.changeEmailGoogle),
            h("button", { class: "btn btn--primary btn--block", type: "submit" }, TEXTS.changeEmailContinue));
        return;
    }

    const withPassword = hasPassword();
    const email = h("input", { type: "email", name: "new-email", required: true, autocomplete: "email" });
    const current = withPassword
        ? h("input", { type: "password", name: "current-password", autocomplete: "current-password" }) : null;
    const next = withPassword
        ? null : h("input", { type: "password", name: "new-password", autocomplete: "new-password" });
    const repeat = withPassword
        ? null : h("input", { type: "password", name: "new-password-repeat", autocomplete: "new-password" });
    const error = h("p", { class: "form-error", role: "alert" });
    const submit = h("button", { class: "btn btn--primary btn--block", type: "submit" }, TEXTS.changeEmailTitle);
    // Ověření současného hesla je přihlášení → chce CAPTCHA (jako změna hesla)
    const captcha = withPassword ? createCaptcha({ lazy: true }) : null;

    card.onsubmit = handleSubmit;
    if (captcha) card.addEventListener("focusin", captcha.prepare, { once: true });
    mount(card, heading,
        field(TEXTS.newEmail, email, TEXTS.changeEmailHint),
        current ? field(TEXTS.currentPassword, current) : null,
        next ? field(TEXTS.newPassword, next, format("passwordHintRules", PASSWORD_MIN_LENGTH)) : null,
        repeat ? field(TEXTS.passwordRepeat, repeat) : null,
        captcha?.element,
        error,
        submit);

    /** Text chyby ve vyplnění, nebo null. */
    function problem() {
        const address = email.value.trim();
        if (!address || !email.checkValidity()) return TEXTS.errorEmail;
        if (address.toLowerCase() === getUser()?.email?.toLowerCase()) return TEXTS.errorEmailSame;
        if (withPassword) return current.value ? null : TEXTS.errorPasswordWrong;
        const weak = passwordProblem(next.value);
        if (weak) return passwordErrorText(weak);
        return next.value === repeat.value ? null : TEXTS.errorPasswordMismatch;
    }

    async function handleSubmit(event) {
        event.preventDefault();
        error.textContent = problem() ?? "";
        if (error.textContent) return;

        submit.disabled = true;
        try {
            const captchaToken = await captcha?.token();
            await requestEmailChange({
                email: email.value.trim(), current: current?.value, next: next?.value, captchaToken,
            });
            toast(TEXTS.changeEmailSent);
            await refreshAccount();
            render(card, false);
        } catch (e) {
            error.textContent = captchaErrorText(e)
                ?? (ERROR_TEXTS[e.code] ? TEXTS[ERROR_TEXTS[e.code]] : passwordErrorText(e.code, format("errorGeneric", e.message)));
            submit.disabled = false;
            captcha?.reset();      // token platí jen jednou
        }
    }
}
