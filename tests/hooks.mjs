// Háček pro načítání modulů (node:module register): import „./supabase.js“
// z web/js přesměruje na tests/stub-supabase.mjs.
// Knihovnu Edge Functions (npm:@supabase/supabase-js) nahradí tests/stub-edge.mjs (V4.5).
const STUB = new URL("./stub-supabase.mjs", import.meta.url).href;
const EDGE_STUB = new URL("./stub-edge.mjs", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
    if (specifier.endsWith("/supabase.js") && context.parentURL?.includes("/web/js/")) {
        return { url: STUB, shortCircuit: true };
    }
    if (specifier.startsWith("npm:@supabase/supabase-js")) return { url: EDGE_STUB, shortCircuit: true };
    return nextResolve(specifier, context);
}
