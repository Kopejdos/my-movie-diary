// Jazyk uložený u účtu (V4.4.6.2) – podle něj Supabase vybere jazyk e-mailu.
// Testy běží s anglickým prohlížečem, jazyk webu je tedy "en".
import { web } from "./setup.mjs";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const stored = new Map();
globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: (key) => stored.delete(key),
};

const { supabase } = await import("./stub-supabase.mjs");
const { markLanguageChanged, syncAccountLanguage } = await import(web("account-language.js"));
const { signUp } = await import(web("auth.js"));

const account = (metadata) => ({ id: "u1", user_metadata: metadata });
let updates;
let response;

beforeEach(() => {
    stored.clear();
    updates = [];
    response = { error: null };
    supabase.auth.updateUser = async (values) => {
        updates.push(values);
        return response;
    };
});

test("registrace uloží k účtu jazyk webu i nick", async () => {
    let sent;
    supabase.auth.signUp = async (values) => {
        sent = values;
        return { data: { session: null }, error: null };
    };
    await signUp({ username: "Tester", email: "test@example.com", password: "abcd1234" });
    assert.deepEqual(sent.options.data, { username: "Tester", lang: "en" });
});

test("starému účtu bez jazyka se jazyk doplní", async () => {
    await syncAccountLanguage(account({ username: "Tester" }));
    assert.deepEqual(updates, [{ data: { lang: "en" } }]);
});

test("uložený jazyk se bez změny v Settings nepřepíše", async () => {
    await syncAccountLanguage(account({ lang: "cs" }));
    assert.deepEqual(updates, []);
});

test("po změně jazyka v Settings se uložený jazyk přepíše, a to jen jednou", async () => {
    markLanguageChanged();
    await syncAccountLanguage(account({ lang: "cs" }));
    await syncAccountLanguage(account({ lang: "cs" }));
    assert.deepEqual(updates, [{ data: { lang: "en" } }]);
});

test("když uložení selže, zkusí se to příště znovu", async () => {
    markLanguageChanged();
    response = { error: new Error("offline") };
    await syncAccountLanguage(account({ lang: "cs" }));
    response = { error: null };
    await syncAccountLanguage(account({ lang: "cs" }));
    assert.equal(updates.length, 2);
});

test("bez přihlášení se nic neposílá a změna počká na přihlášení", async () => {
    markLanguageChanged();
    await syncAccountLanguage(null);
    assert.deepEqual(updates, []);
    await syncAccountLanguage(account({ lang: "cs" }));
    assert.equal(updates.length, 1);
});

test("stejný jazyk se znovu neposílá", async () => {
    markLanguageChanged();
    await syncAccountLanguage(account({ lang: "en" }));
    assert.deepEqual(updates, []);
});
