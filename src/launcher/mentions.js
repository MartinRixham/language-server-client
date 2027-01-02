import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { runGit } from './git.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');

// A name in more files than this is too common for a server to be given them all.
const MAX_FILES = 100;

// Characters that names are made of, in any language there is a server for.
const NAME = /[\p{L}\p{N}_$]+/gu;

// The name at a line and column of a text, from 0, or null if there is none. The column
// can be at its end, as a cursor can.
export function nameAt(text, line, column) {
    for (const { 0: name, index } of (text.split(/\r?\n/)[line] ?? '').matchAll(NAME)) {
        if (index <= column && column <= index + name.length) return name;
    }

    return null;
}

// Each place that a name is in a text, as [{ start, end }].
export function placesOf(text, name) {
    return text.split(/\r?\n/).flatMap((each, line) => [...each.matchAll(NAME)]
        .filter(([found]) => found === name)
        .map(({ index }) => ({ start: { line, column: index }, end: { line, column: index + name.length } })));
}

// The files in a folder that have a name in them, with one of these extensions, or that as
// the whole of their name, as [{ path, text }]. Those with no extension are there too if
// their text matches `firstLine`, if it is given. What .gitignore leaves out is not looked in, nor are packages.
export async function filesMentioning(folder, name, extensions, firstLine = null) {
    const git = GLib.find_program_in_path('git');
    if (!git) return [];

    const find = async (...patterns) => {
        const { output } = await runGit(git, folder,
            'grep', '--no-index', '--exclude-standard', '--no-full-name', '-I', '-l', '-z', '--fixed-strings', '--word-regexp',
            '-e', name, '--', ...patterns, ':(exclude,glob)**/node_modules/**');

        return output.split('\0').filter((each) => each);
    };

    const named = await find(...extensions.flatMap((extension) => [`:(icase)*.${extension}`, `:(glob,icase)**/${extension}`]));
    const unnamed = firstLine ? await find(':(exclude,glob)**/*.*') : [];
    const isUnnamed = new Set(unnamed.map((each) => GLib.build_filenamev([folder, each])));
    const paths = [...new Set([...named, ...unnamed])].slice(0, MAX_FILES)
        .map((each) => GLib.build_filenamev([folder, each]));

    const files = await Promise.all(paths.map(async (path) => {
        try {
            const [bytes] = await Gio.File.new_for_path(path).load_contents_async(null);

            return { path, text: new TextDecoder().decode(bytes) };
        }
        catch {
            // It may have gone since.
            return null;
        }
    }));

    return files.filter((file) => file && (!isUnnamed.has(file.path) || firstLine.test(file.text.split('\n', 1)[0])));
}

// Where code has its types declared beside it, if it does, and the other way round: index.js
// has index.d.ts, and name.py has name.pyi.
const TWINS = [
    [/\.d\.([mc]?)ts$/, '.$1js'],
    [/\.([mc]?)jsx?$/, '.d.$1ts'],
    [/\.pyi$/, '.py'],
    [/\.py$/, '.pyi'],
];

function twinOf(path) {
    const [pattern, twin] = TWINS.find(([each]) => each.test(path)) ?? [];

    return pattern ? path.replace(pattern, twin) : null;
}

// Whether a place in a line is a name that others can use, by what is before it.
const isExported = (path, line, column) => (/\.pyi?$/.test(path)
    ? /^((async\s+)?def\s+|class\s+)?$/.test(line.slice(0, column))
    : /^\s*export\b/.test(line));

// Adds to the `usages` of a name those of what it is exported as from the other, where one
// of them is exported from a file of code, and the other from what declares its types. The server
// takes them to have nothing to do with each other. `files` are { path, text }, and
// findUsages(path, place) gives a promise of those of one.
export async function withDeclared(usages, name, files, findUsages) {
    const texts = new Map(files.map(({ path, text }) => [path, text]));
    const exported = (path) => {
        const lines = (texts.get(path) ?? '').split(/\r?\n/);

        return placesOf(lines.join('\n'), name).filter(({ start }) => isExported(path, lines[start.line], start.column));
    };

    const known = new Set(usages.map(keyOf));
    const all = [...usages];

    for (const path of new Set(usages.map((usage) => usage.path))) {
        const twin = twinOf(path);
        if (!twin || !exported(path).some((place) => known.has(keyOf({ path, ...place })))) continue;

        const [other] = exported(twin);
        if (!other || known.has(keyOf({ path: twin, ...other }))) continue;

        for (const usage of await findUsages(twin, other.start)) {
            if (!known.has(keyOf(usage))) {
                known.add(keyOf(usage));
                all.push(usage);
            }
        }
    }

    return all;
}

const keyOf = ({ path, start: { line, column } }) => `${line}:${column}:${path}`;

// Adds to the `usages` of what is at `asked` those of the `mentions` of its name that are
// of the same thing, as each says where it is defined: all are { path, start, end }.
// definitionsOf(mention) gives a promise of those.
export async function withLinked(asked, usages, mentions, definitionsOf) {
    const links = new Map();
    const link = (from, to) => links.set(from, [...(links.get(from) ?? []), to]);

    await Promise.all(mentions.map(async (mention) => {
        for (const definition of await definitionsOf(mention)) {
            link(keyOf(mention), keyOf(definition));
            link(keyOf(definition), keyOf(mention));
        }
    }));

    const same = new Set([asked, ...usages].map(keyOf));

    // What is added while going through a set is gone through too.
    for (const key of same) {
        links.get(key)?.forEach((other) => same.add(other));
    }

    const known = new Set(usages.map(keyOf));

    return [...usages, ...mentions.filter((mention) => same.has(keyOf(mention)) && !known.has(keyOf(mention)))];
}
