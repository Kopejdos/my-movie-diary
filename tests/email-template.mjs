// Vyhodnotí e-mailovou šablonu Supabase (Go html/template) – jen tu část syntaxe, kterou šablony
// v supabase/templates/ používají. Neznámý zápis skončí chybou, aby se do šablon nedostalo nic,
// co tu není vyzkoušené.

const escapeHtml = (text) => String(text).replace(/[&<>"'+]/g, (char) => `&#${char.charCodeAt(0)};`);

/** @param {string} source text šablony  @param {object} data .Data, .Email, .ConfirmationURL… */
export function renderTemplate(source, data) {
    // Komentáře HTML Go zahodí; „{{-“ a „-}}“ oříznou mezery kolem
    const tokens = source.replace(/<!--[\s\S]*?-->/g, "")
        .replace(/\s*\{\{- /g, "{{ ").replace(/ -\}\}\s*/g, " }}")
        .split(/(\{\{.*?\}\})/s);
    const variables = {};
    const branches = [];                      // { active, taken } pro každé otevřené if
    let output = "";

    const value = (expression) => {
        if (/^"[^"\\]*"$/.test(expression)) return expression.slice(1, -1);
        const variable = expression.match(/^\$(\w+)$/);
        if (variable) {
            if (!(variable[1] in variables)) throw new Error(`Neznámá proměnná ${expression}`);
            return variables[variable[1]];
        }
        const printed = expression.match(/^(?:printf "%v"|print) (\.\S+)$/);
        if (printed) return String(value(printed[1]) ?? "<nil>");
        if (/^(\.\w+)+$/.test(expression)) {
            return expression.slice(1).split(".").reduce((object, key) => object?.[key], data);
        }
        throw new Error(`Neznámý zápis: ${expression}`);
    };
    const condition = (expression) => {
        const equals = expression.match(/^eq (\$\w+) (".*")$/);
        return equals ? value(equals[1]) === value(equals[2]) : Boolean(value(expression));
    };

    for (const token of tokens) {
        const active = branches.every((branch) => branch.active);
        const code = token.match(/^\{\{\s*(.*?)\s*\}\}$/s)?.[1];
        if (code === undefined) {
            if (active) output += token;
            continue;
        }
        const current = branches.at(-1);
        const assignment = code.match(/^\$(\w+) (:?=) (.+)$/s);
        if (code.startsWith("if ")) {
            const met = active && condition(code.slice(3));
            branches.push({ active: met, taken: met });
        } else if (code.startsWith("else if ")) {
            const outer = branches.slice(0, -1).every((branch) => branch.active);
            const met = !current.taken && outer && condition(code.slice(8));
            Object.assign(current, { active: met, taken: current.taken || met });
        } else if (code === "else") {
            Object.assign(current, { active: !current.taken, taken: true });
        } else if (code === "end") {
            branches.pop();
        } else if (assignment) {
            const [, name, operator, expression] = assignment;
            if (operator === "=" && !(name in variables)) throw new Error(`$${name} není založená`);
            if (active) variables[name] = value(expression);
        } else if (active) {
            output += escapeHtml(value(code) ?? "");
        }
    }
    if (branches.length) throw new Error("Chybí {{ end }}");
    return output;
}
