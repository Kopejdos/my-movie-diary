// Změna e-mailu v Settings (V4.4.6.3): ověření hesla, první heslo u účtu z Googlu, chyby
// a návrat z odkazu v e-mailu.
import { web } from "./setup.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { supabase } from "./stub-supabase.mjs";

const { initAuth, requestEmailChange, pendingEmail, authRedirectResult } = await import(web("auth.js"));

const PASSWORD_ACCOUNT = { id: "u1", email: "old@example.com", identities: [{ provider: "email" }] };
const GOOGLE_ACCOUNT = { id: "u2", email: "old@gmail.com", identities: [{ provider: "google" }] };

let calls;
let updateErrors;      // chyby pro jednotlivá volání updateUser po sobě
let signInError;

/** Přihlásí v testu daný účet (projde stejnou cestou jako start webu). */
async function signInAs(user) {
    supabase.auth.getSession = async () => ({ data: { session: { user } } });
    await initAuth();
}

beforeEach(() => {
    calls = [];
    updateErrors = [];
    signInError = null;
    supabase.from = () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "u", username: "Tester" }, error: null }) }) }),
    });
    supabase.auth.signInWithPassword = async (values) => {
        calls.push(["signIn", values]);
        return { error: signInError };
    };
    supabase.auth.updateUser = async (values, options) => {
        calls.push(["update", values, options]);
        return { error: updateErrors.shift() ?? null };
    };
});

test("účet s heslem: nejdřív se ověří současné heslo, pak odejde žádost o změnu", async () => {
    await signInAs(PASSWORD_ACCOUNT);
    await requestEmailChange({ email: "new@example.com", current: "abcd1234", captchaToken: "t" });
    assert.deepEqual(calls[0], ["signIn", { email: "old@example.com", password: "abcd1234", options: { captchaToken: "t" } }]);
    assert.deepEqual(calls[1][1], { email: "new@example.com" });
    assert.match(calls[1][2].emailRedirectTo, /\?email-changed=1$/);
});

test("špatné současné heslo: změna se neodešle", async () => {
    await signInAs(PASSWORD_ACCOUNT);
    signInError = { message: "Invalid login credentials" };
    await assert.rejects(requestEmailChange({ email: "new@example.com", current: "x" }), { code: "wrong_password" });
    assert.equal(calls.length, 1);
});

test("účet jen z Googlu: nová adresa a první heslo odejdou společně, bez ověřování", async () => {
    await signInAs(GOOGLE_ACCOUNT);
    await requestEmailChange({ email: "new@example.com", next: "abcd1234" });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0][1], { email: "new@example.com", password: "abcd1234" });
});

test("účet z Googlu, který už tohle heslo má (opakovaná žádost): pošle se jen adresa", async () => {
    await signInAs(GOOGLE_ACCOUNT);
    updateErrors = [{ code: "same_password", message: "New password should be different from the old password." }];
    await requestEmailChange({ email: "new@example.com", next: "abcd1234" });
    assert.deepEqual(calls.map((call) => call[1]), [{ email: "new@example.com", password: "abcd1234" }, { email: "new@example.com" }]);
});

test("chyby mají kód pro srozumitelnou hlášku", async () => {
    await signInAs(PASSWORD_ACCOUNT);
    const cases = [
        [{ code: "email_exists", message: "A user with this email address has already been registered" }, "email_taken"],
        [{ code: "email_address_invalid", message: "Email address is invalid" }, "email_invalid"],
        [{ code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" }, "rate_limited"],
    ];
    for (const [error, code] of cases) {
        updateErrors = [error];
        await assert.rejects(requestEmailChange({ email: "new@example.com", current: "abcd1234" }), { code });
    }
});

test("čekající adresa: nepotvrzená změna ano, žádná nebo už platná ne", async () => {
    await signInAs({ ...PASSWORD_ACCOUNT, id: "u3", new_email: "new@example.com" });
    assert.equal(pendingEmail(), "new@example.com");
    await signInAs({ ...PASSWORD_ACCOUNT, id: "u4", new_email: "" });
    assert.equal(pendingEmail(), null);
    await signInAs({ ...PASSWORD_ACCOUNT, id: "u5", new_email: "old@example.com" });
    assert.equal(pendingEmail(), null);
});

test("návrat z odkazu: potvrzená změna, poloviční potvrzení, prošlý odkaz, registrace", () => {
    const result = (query) => authRedirectResult(new URL(`https://example.com/${query}`));
    assert.equal(result("?email-changed=1&code=abc").type, "email-changed");
    assert.equal(result("?email-changed=1&message=Confirmation+link+accepted").type, "email-change-half");
    assert.equal(result("?email-changed=1#message=Confirmation+link+accepted").type, "email-change-half");
    const expired = result("?email-changed=1&error=access_denied&error_code=otp_expired");
    assert.equal(expired.type, "error");
    assert.equal(expired.emailChange, true);
    assert.equal(result("?code=abc").type, "email-confirmed");
    assert.equal(result("?reset=1&code=abc").type, "recovery");
    assert.equal(result(""), null);
});
