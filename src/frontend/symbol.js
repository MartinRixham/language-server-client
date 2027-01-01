// What a symbol's name is made of. In CSS that includes hyphens.
const NAME = /[\p{L}\p{M}\p{N}_$]+/gu;
const CSS_NAME = /[\p{L}\p{M}\p{N}_-]+/gu;

// The names in code from a file, as matchAll gives them. They may be numbers too.
export function namesIn(code, fileName) {
    return code.matchAll(/\.s?css$/i.test(fileName) ? CSS_NAME : NAME);
}

// The symbol that the selection from `start` to `end` is in or beside, as { text,
// line, column }, with where it starts, counted from 0. Null if there is none, or
// if more than that is selected. It may be a keyword, or in a comment.
export function symbolAt(source, start, end, fileName) {
    const lineStart = source.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = source.indexOf('\n', start);
    const code = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd);

    for (const { 0: text, index: column } of namesIn(code, fileName)) {
        const from = lineStart + column;

        if (from <= start && from + text.length >= end && start <= from + text.length) {
            // Otherwise it is a number.
            if (/^\p{N}/u.test(text)) return null;

            return { text, line: source.slice(0, lineStart).split('\n').length - 1, column };
        }
    }

    return null;
}
