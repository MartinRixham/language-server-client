import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { runGit } from './git.js';

Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'close_async');

const BATCH = 200;

// How long to gather changes for before telling of them, in milliseconds, as they
// often come many at a time.
const GATHER_DELAY = 100;

// The system limits how many directories can be watched, for all apps together.
const MAX_DIRECTORIES = 10_000;

const { CHANGES_DONE_HINT, CREATED, DELETED, ATTRIBUTE_CHANGED } = Gio.FileMonitorEvent;

// Not CHANGED, which comes while a file is still being written.
const TELLING = new Set([CHANGES_DONE_HINT, CREATED, DELETED, ATTRIBUTE_CHANGED]);

const join = (...names) => GLib.build_filenamev(names);

const isInside = (path, directory) => path === directory || path.startsWith(`${directory}/`);

// The directories right inside one, but not links to any, which could go round in
// circles.
async function directoriesIn(path) {
    const found = [];

    try {
        const enumerator = await Gio.File.new_for_path(path).enumerate_children_async(
            'standard::name,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_LOW, null);

        for (;;) {
            const infos = await enumerator.next_files_async(BATCH, GLib.PRIORITY_LOW, null);
            if (!infos.length) break;

            for (const info of infos) {
                if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                    found.push(join(path, info.get_name()));
                }
            }
        }

        await enumerator.close_async(GLib.PRIORITY_LOW, null);
    }
    catch {
        // It may be gone already, or not be the user's to read.
    }

    return found;
}

// Notices what changes in a folder, and in what Git keeps of it, whoever changes
// it. Directories that Git ignores can be huge, and are left out until they are
// given to watchDirectory().
export class FolderWatcher {

    #folder = null;

    #maxDirectories;

    // By the path of the directory each watches.
    #monitors = new Map();

    // The paths that have changed and are still to be told of.
    #changed = new Set();

    // Those of them that are new, and may be directories to watch.
    #created = new Set();

    #timer = null;

    // Gives the changes to who waits for them, if anyone does.
    #deliver = null;

    constructor(maxDirectories = MAX_DIRECTORIES) {
        this.#maxDirectories = maxDirectories;
    }

    // Watches a folder in place of any before, and resolves once it watches all
    // that is inside.
    async watchFolder(folder) {
        this.stop();
        this.#folder = folder;
        this.#watch(folder);
        await this.#watchGit(folder);
        await this.#watchInside([folder]);
    }

    // Watches one directory in the folder, ignored or not.
    watchDirectory(path) {
        if (this.#folder !== null && isInside(path, this.#folder)) {
            this.#watch(path);
        }
    }

    // Waits until something has changed, and gives the paths of what has.
    async nextChanges() {
        // The page may have been loaded again, and the old one still waiting.
        this.#deliver?.();

        if (!this.#changed.size || this.#timer) {
            await new Promise((resolve) => { this.#deliver = resolve; });
        }

        const changed = [...this.#changed];
        this.#changed.clear();

        return changed;
    }

    stop() {
        for (const monitor of this.#monitors.values()) {
            monitor.cancel();
        }

        clearTimeout(this.#timer);
        this.#timer = null;
        this.#monitors.clear();
        this.#changed.clear();
        this.#created.clear();
        this.#folder = null;
    }

    #watch(path) {
        if (this.#monitors.has(path)) return;

        try {
            const monitor = Gio.File.new_for_path(path).monitor_directory(Gio.FileMonitorFlags.NONE, null);
            monitor.connect('changed', (_, file, other, event) => this.#notice(file.get_path(), event));
            this.#monitors.set(path, monitor);
        }
        catch (e) {
            // The app still looks again when it gets the focus.
            console.warn(`Watching ${path}: ${e.message}`);
        }
    }

    // Watches what changes with every commit and whenever anything is staged: the
    // index, and the log of what HEAD has been.
    async #watchGit(folder) {
        const git = GLib.find_program_in_path('git');
        if (!git) return;

        const { ok, output } = await runGit(git, folder, 'rev-parse', '--absolute-git-dir');
        if (!ok || folder !== this.#folder) return;

        const directory = output.replace(/\n$/, '');
        this.#watch(directory);
        this.#watch(join(directory, 'logs'));
    }

    // Watches all in the directories but what Git ignores, the nearest first.
    async #watchInside(directories) {
        const folder = this.#folder;
        const ignored = await this.#ignoredIn(folder);
        const queue = [...directories];

        for (let i = 0; i < queue.length; i++) {
            for (const path of await directoriesIn(queue[i])) {
                if (folder !== this.#folder || this.#monitors.size >= this.#maxDirectories) return;

                if (!path.endsWith('/.git') && !ignored.has(path)) {
                    this.#watch(path);
                    queue.push(path);
                }
            }
        }
    }

    async #ignoredIn(folder) {
        const git = GLib.find_program_in_path('git');
        if (!git) return new Set();

        const { output } = await runGit(git, folder,
            'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z');

        return new Set(output.split('\0').filter((name) => name.endsWith('/'))
            .map((name) => join(folder, name.slice(0, -1))));
    }

    #notice(path, event) {
        // Git makes a lock before each change, which is then not finished.
        if (!TELLING.has(event) || (path.endsWith('.lock') && path.includes('/.git/'))) return;

        if (event === DELETED) {
            this.#forget(path);
        }
        else if (event === CREATED) {
            this.#created.add(path);
        }

        this.#changed.add(path);
        this.#timer ??= setTimeout(() => this.#tell(), GATHER_DELAY);
    }

    // Stops watching a directory that has gone. It may have only moved, and would
    // go on telling of changes by its old path.
    #forget(path) {
        for (const [watched, monitor] of this.#monitors) {
            if (isInside(watched, path)) {
                monitor.cancel();
                this.#monitors.delete(watched);
            }
        }
    }

    async #tell() {
        const timer = this.#timer;

        try {
            await this.#watchCreated();
        }
        catch (e) {
            logError(e, 'Watching new directories');
        }

        // Another folder was opened meanwhile.
        if (timer !== this.#timer) return;

        this.#timer = null;
        this.#deliver?.();
        this.#deliver = null;
    }

    // Watches the new directories, before they are told of, so nothing that
    // comes after is missed.
    async #watchCreated() {
        const folder = this.#folder;
        const created = [...this.#created].filter((path) => Gio.File.new_for_path(path)
            .query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY);
        this.#created.clear();

        if (created.includes(join(folder, '.git'))) {
            await this.#watchGit(folder);
        }

        const inFolder = created.filter((path) => isInside(path, folder) && !`${path}/`.includes('/.git/'));
        if (!inFolder.length) return;

        const ignored = await this.#ignoredIn(folder);
        if (folder !== this.#folder) return;

        const wanted = inFolder.filter((path) => ![...ignored].some((directory) => isInside(path, directory)));

        for (const path of wanted) {
            this.#watch(path);
        }

        if (wanted.length) {
            await this.#watchInside(wanted);
        }
    }
}

// What the page can do with a watcher, through app.api.call().
export function watchApi(watcher) {
    return {
        watchFolder: (folder) => watcher.watchFolder(folder),
        nextChanges: () => watcher.nextChanges(),
    };
}
