import { Text } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { DirectoryRow } from './directory-row.js';
import { FileRow } from './file-row.js';

export class FileTree {

    folder = '';

    treeRows = [];

    #onOpen;

    #onError;

    #selected = null;

    #modified = new Set();

    constructor(onOpen, onError) {
        this.#onOpen = onOpen;
        this.#onError = onError;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/file-tree.html');
    }

    folderName = new Text(() => this.folder);

    async openFolder({ path, name }) {
        this.folder = name;
        this.#modified.clear();
        this.treeRows.splice(0, this.treeRows.length);

        const rows = await this.#load(path, 0);
        // Unless yet another folder was opened meanwhile.
        if (rows &&
            this.folder === name &&
            !this.treeRows.length) {

            this.treeRows.push(...rows);
        }
    }

    select(path) {
        this.#selected = path;

        for (const row of this.#allRows()) {
            row.selected = row.path === path;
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

    async #load(path, depth) {
        try {
            const entries = await app.api.call('listDirectory', path);

            return entries.map((entry) => {
                const row = this.#createRow(entry, depth);
                row.selected = row.path === this.#selected;
                row.modified = this.#modified.has(row.path);

                return row;
            });
        }
        catch (error) {
            this.#onError(error);

            return null;
        }
    }

    #createRow(entry, depth) {
        if (entry.directory) {
            return new DirectoryRow(entry, depth, (path, childDepth) => this.#load(path, childDepth));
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
