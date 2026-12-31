import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { runGit, startGit } from './git.js';

Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_async');

// How many matching lines to find, as more than this is no use to read.
export const MAX_MATCHES = 300;

// The lines to give on either side of each match.
export const CONTEXT = 2;

// A longer line, as in minified code, is cut to this, from a little before the
// match.
const MAX_LINE = 300;
const LEAD = 40;

// Has git look at the files on disk, whether or not the folder is in a
// repository, and so in submodules too. It leaves out what .gitignore does.
const GREP = ['grep', '--no-index', '--exclude-standard', '--no-color', '--no-full-name', '-z', '--fixed-strings'];

const NUL = 0;
const NEWLINE = 10;

const CHUNK = 64 * 1024;

// Of a line that git grep printed, its { name, line, column, text }, or null if
// it only separates others. The column is null if the line does not match.
export function parseLine(bytes) {
    const fields = [];
    let start = 0;

    const next = () => {
        const end = bytes.indexOf(NUL, start);
        if (end < 0) return false;

        fields.push(decode(bytes.subarray(start, end)));
        start = end + 1;

        return true;
    };

    // Text has no NUL in it, so there are three only if there is a column.
    while (fields.length < 3 && next());

    if (fields.length < 2) return null;

    const [name, line, column] = fields;
    const text = bytes.subarray(start);

    return {
        name,
        line: Number(line),
        // Git counts in bytes, from 1.
        column: column === undefined ? null : decode(text.subarray(0, Number(column) - 1)).length,
        text: decode(text).replace(/\r$/, ''),
    };
}

// Each line of a stream, as bytes. Gio's own way to read one would end it, in GJS,
// at its first NUL.
async function* linesOf(stream) {
    // The parts so far of a line that is not at its end.
    let parts = [];

    for (;;) {
        const chunk = (await stream.read_bytes_async(CHUNK, GLib.PRIORITY_DEFAULT, null)).toArray();
        if (!chunk.length) break;

        let start = 0;

        for (let end; (end = chunk.indexOf(NEWLINE, start)) >= 0; start = end + 1) {
            yield join([...parts, chunk.subarray(start, end)]);
            parts = [];
        }

        parts.push(chunk.subarray(start));
    }

    const last = join(parts);

    if (last.length) {
        yield last;
    }
}

function join(parts) {
    if (parts.length === 1) return parts[0];

    const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
    let at = 0;

    for (const part of parts) {
        joined.set(part, at);
        at += part.length;
    }

    return joined;
}

function decode(bytes) {
    return new TextDecoder().decode(bytes);
}

// Where a line is cut from, if it is too long, to show what is at the column.
export function cutStart(text, column) {
    return text.length <= MAX_LINE ? 0 : Math.max(0, (column ?? 0) - LEAD);
}

export function shorten(text, column) {
    const start = cutStart(text, column);

    return text.slice(start, start + MAX_LINE);
}

// Gathers lines into snippets, each of lines that follow one another, by file.
class Snippets {

    files = [];

    count = 0;

    #next = 0;

    add({ name, line, column, text }) {
        let file = this.files.at(-1);

        if (file?.name !== name) {
            file = { name, snippets: [] };
            this.files.push(file);
        }

        if (!file.snippets.length || line !== this.#next) {
            file.snippets.push({ line, lines: [], matches: [] });
        }

        const snippet = file.snippets.at(-1);
        snippet.lines.push(shorten(text, column));
        this.#next = line + 1;

        if (column !== null) {
            snippet.matches.push({ line, column });
            this.count++;
        }
    }

    // Without what led up to a match that was not added.
    finish() {
        for (const file of this.files) {
            file.snippets = file.snippets.filter(({ matches }) => matches.length);
        }

        return this.files.filter(({ snippets }) => snippets.length);
    }
}

function findGit() {
    const git = GLib.find_program_in_path('git');

    if (!git) {
        throw new Error('Git is not installed');
    }

    return git;
}

export function searchApi() {
    // The search under way, if any.
    let current = null;

    function stop() {
        current?.force_exit();
        current = null;
    }

    return {
        // The names of the files in the folder and those inside it, relative to
        // it, but for the ones that Git ignores.
        async listFiles(folder) {
            // Those without a match, which is every one.
            const { status, output, error } = await runGit(findGit(), folder,
                ...GREP, '--files-without-match', '-e', GLib.uuid_string_random());

            // It is 1 if there are none.
            if (status > 1) {
                throw new Error(error);
            }

            return output.split('\0').filter((name) => name);
        },

        // { files: [{ name, snippets }], more }, where the text is in the
        // folder's files, whatever its case. Each snippet is { line, lines,
        // matches }: the number of its first line, the lines, and the
        // { line, column } of the first match in each that has any. `more` is
        // whether there are others. Null if another search took its place.
        async searchText(folder, text) {
            stop();

            const process = startGit(findGit(), folder, Gio.SubprocessFlags.STDERR_SILENCE,
                ...GREP, '-I', '--line-number', '--column', '--ignore-case', `--context=${CONTEXT}`, '-e', text);
            current = process;

            const stream = process.get_stdout_pipe();
            const found = new Snippets();
            let more = false;

            try {
                for await (const bytes of linesOf(stream)) {
                    if (current !== process) return null;

                    const line = parseLine(bytes);
                    if (!line) continue;

                    if (line.column !== null && found.count === MAX_MATCHES) {
                        more = true;
                        break;
                    }

                    found.add(line);
                }
            }
            finally {
                stream.close(null);
            }

            if (current !== process) return null;

            if (more) {
                stop();
            }
            else {
                await process.wait_async(null);
                if (current !== process) return null;

                current = null;

                // It is 1 if there are no matches.
                if (!process.get_if_exited() || process.get_exit_status() > 1) {
                    throw new Error('Git could not search the folder');
                }
            }

            return { files: found.finish(), more };
        },

        stopSearch: stop,
    };
}
