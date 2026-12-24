// Úložiště katalogu v prohlížeči (IndexedDB, V4.11) – jen veřejná data: kolekce, filmy, kategorie.
// Každý díl katalogu je jeden záznam { key: "cs|f12", hash, data }. Když úložiště nejde použít
// (soukromé okno, plný disk), chová se jako prázdné a web katalog stáhne.
//
// index.html načítá tenhle soubor zvlášť, ještě před aplikací: čtení začne hned a katalog je
// připravený, než se aplikace rozběhne. Proto nesmí nic importovat.

const NAME = "mmd-catalog";
const VERSION = 1;              // zvýšit při změně tvaru dílů (sloupce v catalog_sync) – uložený katalog se zahodí
const STORE = "parts";
const READ_LIMIT_MS = 3000;     // některé prohlížeče na otevření občas neodpoví nikdy – pak se katalog stáhne

let opening = null;

function open() {
    return opening ??= new Promise((resolve, reject) => {
        const request = indexedDB.open(NAME, VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
            db.createObjectStore(STORE, { keyPath: "key" });
        };
        request.onsuccess = () => {
            // novější verze webu v jiné záložce chce úložiště změnit – uvolnit ho
            request.result.onversionchange = () => { request.result.close(); opening = null; };
            resolve(request.result);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("IndexedDB blocked"));
    });
}

/** Všechny uložené záznamy (je uložený jen jeden jazyk). */
async function readAll() {
    const db = await open();
    return await new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

let early = typeof indexedDB === "undefined" ? null : readAll();
early?.catch(() => {});

/** Uložené díly v jazyce: Map(díl → { hash, data }). */
export async function readParts(lang) {
    const reading = early ?? readAll();
    early = null;
    const rows = await Promise.race([reading, new Promise((_, reject) => {
        setTimeout(() => reject(new Error("IndexedDB timeout")), READ_LIMIT_MS);
    })]);
    return new Map(rows.filter((row) => row.key.startsWith(`${lang}|`))
        .map(({ key, hash, data }) => [key.slice(lang.length + 1), { hash, data }]));
}

/** Zapíše změny najednou (buď všechny, nebo žádnou); jiné jazyky smaže – používá se jen jeden. */
export async function writeParts(lang, { changed, gone }) {
    const db = await open();
    await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, "readwrite");
        const store = transaction.objectStore(STORE);
        store.delete(IDBKeyRange.upperBound(`${lang}|`, true));
        store.delete(IDBKeyRange.lowerBound(`${lang}|\uffff`, true));
        for (const [key, { hash, data }] of Object.entries(changed)) store.put({ key: `${lang}|${key}`, hash, data });
        for (const key of gone) store.delete(`${lang}|${key}`);
        transaction.oncomplete = resolve;
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
}
