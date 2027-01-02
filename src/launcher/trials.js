import GLib from 'gi://GLib';

import { TRIALS } from './cache.js';

// Has a server find what is wrong in settings of its own that it does not take as an open
// file, but only reads from disk, for what is beside them, and not again for some time. So
// what the user has, which may not be saved, is put in a new directory each time, and the
// server is given an empty file that would be beside it.
export class Trials {

    // What to call the empty file, and its language, by the name of the settings.
    #besides;

    #open;

    #close;

    // By the path of the settings that were made: { path, version, beside }, of those
    // that they are a copy of, and the path of the empty file.
    #made = new Map();

    // `besides` is { name: { name, language } }. open(path, language, text) gives the server
    // a file, and close(path) takes it back.
    constructor(besides, open, close) {
        this.#besides = besides;
        this.#open = open;
        this.#close = close;
    }

    // Whether a file is such settings.
    isFor(path) {
        return Object.hasOwn(this.#besides, GLib.path_get_basename(path));
    }

    start(path, version, text) {
        const name = GLib.path_get_basename(path);
        const { name: empty, language } = this.#besides[name];
        const directory = GLib.build_filenamev([TRIALS, GLib.uuid_string_random()]);
        const made = GLib.build_filenamev([directory, name]);
        const beside = GLib.build_filenamev([directory, empty]);

        GLib.mkdir_with_parents(directory, 0o700);
        this.#made.set(made, { path, version, beside });
        GLib.file_set_contents(made, text);
        this.#open(beside, language, '');
    }

    // Which settings, as { path, version }, the server has said something of by what it calls
    // `path`, or null if that is none. It says what is wrong in them before the empty file,
    // so is done once it has said something of that.
    take(path) {
        for (const [made, { beside }] of this.#made) {
            if (beside === path) {
                this.#close(beside);
                this.#remove(made);
                break;
            }
        }

        return this.#made.get(path) ?? null;
    }

    // Once the server has gone.
    clear() {
        for (const made of [...this.#made.keys()]) {
            this.#remove(made);
        }
    }

    #remove(made) {
        this.#made.delete(made);
        GLib.unlink(made);
        GLib.rmdir(GLib.path_get_dirname(made));
    }
}
