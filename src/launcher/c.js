import GLib from 'gi://GLib';

import { linesIn } from './project.js';

// What to tell clangd of C and C++ files that nothing in the folder says how to compile.

const HEADER = /\.(h|hh|hpp|hxx|ipp|inl|tpp)$/;

// Headers that clang does not know to be that by their names.
const BODIES = /\.(ipp|inl|tpp)$/;

// More places to look than this would be slow, and few of them right.
const MAX_DIRECTORIES = 100;

// Where headers are for others to include, by the name that most projects give it.
const includesIn = (paths) => [...new Set(paths.filter((path) => HEADER.test(path))
    .flatMap((path) => path.match(/^.*?\/include(?=\/)/) ?? []))];

// Where else there has to be looked for what files include, as [{ path, name }],
// for it to be one of the headers at `paths`. Those that are most often of use are first.
// What is in angle brackets, if it `isAngled`, is not looked for beside the file.
export function quotedIn(paths, includes, isAngled = false) {
    const headers = Map.groupBy(paths.filter((path) => HEADER.test(path)), (path) => GLib.path_get_basename(path));
    const all = new Set(paths);
    const counts = new Map();

    for (const { path, name } of includes) {
        if (!isAngled && all.has(GLib.canonicalize_filename(name, GLib.path_get_dirname(path)))) continue;

        for (const header of headers.get(GLib.path_get_basename(name)) ?? []) {
            if (header.endsWith(`/${name}`)) {
                const directory = header.slice(0, -name.length - 1) || '/';
                counts.set(directory, (counts.get(directory) ?? 0) + 1);
            }
        }
    }

    return [...counts].toSorted(([, a], [, b]) => b - a).slice(0, MAX_DIRECTORIES).map(([directory]) => directory);
}

// What clangd would run for each by itself, once it is open, if it knew of those.
export async function clangProject(paths, folder, patterns) {
    const lines = await linesIn(folder, '^[[:space:]]*#[[:space:]]*include[[:space:]]*["<]', patterns);
    const included = (pattern) => lines.map(({ path, line }) => ({ path, name: line.match(pattern)?.[1] }))
        .filter(({ name }) => name);
    const known = includesIn(paths);

    const options = [
        ...known.map((directory) => `-I${directory}`),
        ...quotedIn(paths, included(/include\s*"([^"]*)"/)).flatMap((directory) => ['-iquote', directory]),
        // After the system's own, as a project can have its own string.h.
        ...quotedIn(paths, included(/include\s*<([^>]*)>/), true).filter((directory) => !known.includes(directory))
            .flatMap((directory) => ['-idirafter', directory]),
    ];

    return {
        compilationDatabaseChanges: Object.fromEntries(paths.filter((path) => !HEADER.test(path) || BODIES.test(path)).map((path) => [path, {
            workingDirectory: path.slice(0, path.lastIndexOf('/')) || '/',
            compilationCommand: ['clang', ...options, ...(BODIES.test(path) ? ['-xc++-header'] : []), path],
        }])),
    };
}
