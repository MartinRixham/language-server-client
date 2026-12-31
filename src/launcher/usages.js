import Gio from 'gi://Gio';

import { CONTEXT, cutStart, MAX_MATCHES, shorten } from './search.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');

const compare = (a, b) => (a < b ? -1 : Number(a > b));

const inOrder = (a, b) => compare(a.path, b.path)
    || a.start.line - b.start.line || a.start.column - b.start.column;

const isSame = (a, b) => !!b && inOrder(a, b) === 0;

async function read(path) {
    try {
        const [bytes] = await Gio.File.new_for_path(path).load_contents_async(null);

        return new TextDecoder().decode(bytes);
    }
    catch (e) {
        // It may be gone since the server read it.
        logError(e, `Reading ${path}`);
        return null;
    }
}

// The lines around the usages in one file, joined where they meet.
function snippetsOf(usages, lines) {
    const snippets = [];
    let next = -1;

    for (const line of new Set(usages.map(({ start }) => start.line))) {
        // The file may be shorter than when the server read it.
        if (line >= lines.length) continue;

        const from = Math.max(0, line - CONTEXT);

        if (!snippets.length || from > next) {
            snippets.push({ line: from + 1, lines: [], matches: [] });
            next = from;
        }

        const snippet = snippets.at(-1);
        const end = Math.min(line + CONTEXT + 1, lines.length);

        for (; next < end; next++) {
            snippet.lines.push(shorten(lines[next]));
        }

        const text = lines[line];
        const found = usages.filter(({ start }) => start.line === line);
        const cut = cutStart(text, found[0].start.column);
        snippet.lines[line + 1 - snippet.line] = shorten(text, found[0].start.column);

        for (const { start, end: { line: endLine, column } } of found) {
            const length = Math.max(0, (endLine === line ? column : text.length) - start.column);
            snippet.matches.push({ line: line + 1, column: start.column, length, shownAt: start.column - cut });
        }
    }

    return snippets;
}

// The code around usages, as LanguageClient gives them, in the form that
// searchText gives matches: { files: [{ name, snippets }], more }. A file outside
// the folder has its whole path as its name. There is a match for every usage,
// even if others are on its line, which has its `length` as well, and `shownAt`,
// its column in the line as it is given, which may be cut. textOf(path) gives the
// text of a file that may not be as it is on disk.
export async function usageSnippets(usages, folder, textOf) {
    const sorted = usages.toSorted(inOrder).filter((usage, i, all) => !isSame(usage, all[i - 1]));
    const byPath = Map.groupBy(sorted.slice(0, MAX_MATCHES), ({ path }) => path);
    const inside = folder.endsWith('/') ? folder : `${folder}/`;

    const files = await Promise.all([...byPath].map(async ([path, found]) => {
        const text = textOf(path) ?? await read(path) ?? '';

        return {
            name: path.startsWith(inside) ? path.slice(inside.length) : path,
            // The newline that ends the last line does not start another.
            snippets: text ? snippetsOf(found, text.replace(/\r?\n$/, '').split(/\r?\n/)) : [],
        };
    }));

    return { files: files.filter(({ snippets }) => snippets.length), more: sorted.length > MAX_MATCHES };
}
