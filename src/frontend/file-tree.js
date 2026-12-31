import { Text } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { TreeRow } from './tree-row.js';

// The side bar: a folder's files. `treeRows` are the rows on show, in order,
// each with its depth; opening a directory adds its rows after its own.
export class FileTree {

    folder = '';

    treeRows = [];

    #onOpen;

    #onError;

    #selected = null;

    #modified = new Set();

    // The row that Tab reaches; the arrow keys move from it.
    #tabStop = null;

    // onOpen(path, name) is called for a file the user chooses.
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
        this.#tabStop = null;
        this.treeRows.splice(0, this.treeRows.length);

        const rows = await this.#load(path, 0);
        // Unless yet another folder was opened meanwhile.
        if (rows &&
            this.folder === name &&
            !this.treeRows.length) {

            this.treeRows.push(...rows);

            if (rows.length) {
                this.#setTabStop(rows[0]);
            }
        }
    }

    select(path) {
        this.#selected = path;

        for (const row of this.treeRows) {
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

        for (const row of this.treeRows) {
            if (row.path === path) {
                row.modified = modified;
            }
        }
    }

    async #load(path, depth) {
        try {
            const entries = await app.api.call('listDirectory', path);

            return entries.map((entry) => {
                const row = new TreeRow(entry, depth, () => this.#activate(row));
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

    #activate(row) {
        this.#setTabStop(row);

        if (!row.directory) {
            this.#onOpen(row.path, row.name);
        }
        else if (row.expanded) {
            this.#collapse(row);
        }
        else {
            this.#expand(row);
        }
    }

    async #expand(row) {
        row.expanded = true;
        const rows = await this.#load(row.path, row.depth + 1);

        // It may have been closed, or its own parent, while it loaded, or
        // closed and opened again, and so filled already.
        const index = this.treeRows.indexOf(row);

        if (!rows) {
            row.expanded = false;
        }
        else if (index >= 0 && row.expanded && !this.#childCount(index)) {
            this.treeRows.splice(index + 1, 0, ...rows);
        }
    }

    #collapse(row) {
        const index = this.treeRows.indexOf(row);
        row.expanded = false;
        this.treeRows.splice(index + 1, this.#childCount(index));
    }

    // How many rows after the one at `index` are inside it.
    #childCount(index) {
        const { depth } = this.treeRows[index];
        let end = index + 1;

        while (end < this.treeRows.length && this.treeRows[end].depth > depth) {
            end++;
        }

        return end - index - 1;
    }

    #setTabStop(row) {
        if (this.#tabStop) {
            this.#tabStop.tabStop = false;
        }

        this.#tabStop = row;
        row.tabStop = true;
    }
}
