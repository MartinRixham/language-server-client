import { Binding, Text } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { DirectoryRow } from './directory-row.js';
import { FileRow } from './file-row.js';
import { GitStatus } from './git-status.js';

export class FileTree {

    folder = '';

    treeRows = [];

    #onOpen;

    #onError;

    #selected = null;

    // The row that has the focus, or gets it when the tree does.
    #current = null;

    #modified = new Set();

    #path = null;

    #gitStatus = new GitStatus();

    #refreshing = false;

    // Whether something may have changed since the refresh under way began.
    #stale = false;

    constructor(onOpen, onError) {
        this.#onOpen = onOpen;
        this.#onError = onError;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/file-tree.html');
    }

    folderName = new Text(() => this.folder);

    tree = new Binding({
        events: {
            focusin({ target }) {
                const row = [...this.#allRows()].find((found) => found.isAt(target));

                if (row) {
                    this.#setCurrent(row);
                }
            },
            keydown(event) { this.#keyDown(event); },
        },
    });

    #keyDown(event) {
        if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;

        const rows = [...this.#allRows()];
        const index = rows.findIndex((row) => row.isAt(event.target));
        if (index < 0) return;

        if (event.key === 'ArrowUp') {
            rows[index - 1]?.focus();
        }
        else if (event.key === 'ArrowDown') {
            rows[index + 1]?.focus();
        }
        else if (event.key === 'Enter') {
            // Holding it down would open and close a directory over and over.
            if (!event.repeat) {
                rows[index].activate();
            }
        }
        else {
            return;
        }

        // Or the tree would scroll, or Enter reach the file it opened.
        event.preventDefault();
    }

    #setCurrent(row) {
        if (this.#current) {
            this.#current.tabStop = false;
        }

        this.#current = row;
        row.tabStop = true;
    }

    async openFolder({ path, name }) {
        this.folder = name;
        this.#path = path;
        this.#modified.clear();
        this.#gitStatus = new GitStatus();
        this.treeRows.splice(0, this.treeRows.length);

        // The rows need not wait for it, as it can be slow.
        this.refreshStatus();

        await this.#load(path, 0, (rows) => {
            // Unless yet another folder was opened meanwhile.
            if (this.folder === name && !this.treeRows.length) {
                this.treeRows.push(...rows);

                if (rows.length) {
                    this.#setCurrent(rows[0]);
                }
            }
        });
    }

    // Selects the file's row, and shows it, opening the directories it is in.
    // Null selects none.
    async select(path) {
        this.#selected = path;

        for (const row of this.#allRows()) {
            row.selected = row.path === path;
        }

        if (path !== null) {
            await this.#reveal(path);
        }
    }

    async #reveal(path) {
        let rows = this.treeRows;

        for (;;) {
            const row = [...rows].find((found) => found.path === path
                || (found.children && path.startsWith(`${found.path}/`)));

            if (!row) return;

            if (row.path === path) {
                this.#setCurrent(row);
                row.reveal();
                return;
            }

            await row.expand();

            // Another file was selected meanwhile.
            if (this.#selected !== path) return;

            rows = row.children;
        }
    }

    setModified(path, modified) {
        if (modified) {
            this.#modified.add(path);
        }
        else {
            this.#modified.delete(path);
        }

        for (const row of this.#allRows()) {
            if (row.path === path) {
                row.modified = modified;
            }
        }
    }

    // Has git look again at what has changed. It runs once at a time, and once
    // more if asked meanwhile.
    async refreshStatus() {
        this.#stale = true;

        if (this.#refreshing || this.#path === null) return;

        this.#refreshing = true;

        while (this.#stale) {
            this.#stale = false;
            await this.#readStatus(this.#path);
        }

        this.#refreshing = false;
    }

    async #readStatus(path) {
        let entries;
        try {
            entries = await app.api.call('gitStatus', path);
        }
        catch (error) {
            // The tree is still of use without it, and a toast at every
            // refresh would not be.
            console.warn(`git status: ${error?.message ?? error}`);
            return;
        }

        // Another folder was opened meanwhile.
        if (path !== this.#path) return;

        this.#gitStatus = new GitStatus(entries);

        for (const row of this.#allRows()) {
            row.status = this.#gitStatus.of(row.path);
        }
    }

    // Gives a directory's rows to add(rows), and resolves to whether it could.
    // They must be in the tree at once, or they would miss any change to what
    // they show that came before they were.
    async #load(path, depth, add) {
        let entries;
        try {
            entries = await app.api.call('listDirectory', path);
        }
        catch (error) {
            this.#onError(error);

            return false;
        }

        add(entries.map((entry) => {
            const row = this.#createRow(entry, depth);
            row.selected = row.path === this.#selected;
            row.modified = this.#modified.has(row.path);
            row.status = this.#gitStatus.of(row.path);

            return row;
        }));

        return true;
    }

    #createRow(entry, depth) {
        if (entry.directory) {
            return new DirectoryRow(entry, depth, (...args) => this.#load(...args));
        }

        return new FileRow(entry, depth, () => this.#onOpen(entry.path, entry.name));
    }

    // Every row in the tree, each directory's followed by those inside it.
    *#allRows(rows = this.treeRows) {
        for (const row of rows) {
            yield row;

            if (row.children) {
                yield* this.#allRows(row.children);
            }
        }
    }
}
