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

// The files in a folder that have a name in them, with one of these extensions, as
// [{ path, text }]. What .gitignore leaves out is not looked in, nor are packages.
export async function filesMentioning(folder, name, extensions) {
    const git = GLib.find_program_in_path('git');
    if (!git) return [];

    const { output } = await runGit(git, folder,
        'grep', '--no-index', '--exclude-standard', '--no-full-name', '-I', '-l', '-z', '--fixed-strings', '--word-regexp',
        '-e', name, '--', ...extensions.map((extension) => `*.${extension}`), ':(exclude,glob)**/node_modules/**');

    const paths = output.split('\0').filter((each) => each).slice(0, MAX_FILES)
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

    return files.filter((file) => file);
}
