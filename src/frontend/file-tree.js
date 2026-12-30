import { Binding, Text } from './lib/datum/Datum.js';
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
        if (rows && this.folder === name && !this.treeRows.length) {
            this.treeRows.push(...rows);
            if (rows.length) this.#setTabStop(rows[0]);
        }
    }

    select(path) {
        this.#selected = path;
        for (const row of this.treeRows) row.selected = row.path === path;
    }

    setModified(path, modified) {
        if (modified) this.#modified.add(path);
        else this.#modified.delete(path);

        for (const row of this.treeRows) {
            if (row.path === path) row.modified = modified;
        }
    }

    // The directory's rows, or null if it cannot be read.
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
        catch (e) {
            this.#onError(e);
            return null;
        }
    }

    #activate(row) {
        this.#setTabStop(row);
        if (!row.directory) this.#onOpen(row.path, row.name);
        else if (row.expanded) this.#collapse(row);
        else this.#expand(row);
    }

    async #expand(row) {
        row.expanded = true;
        const rows = await this.#load(row.path, row.depth + 1);

        // It may have been closed, or its own parent, while it loaded, or
        // closed and opened again, and so filled already.
        const index = this.treeRows.indexOf(row);
        if (!rows) row.expanded = false;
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
        while (end < this.treeRows.length && this.treeRows[end].depth > depth) end++;
        return end - index - 1;
    }

    #setTabStop(row) {
        if (this.#tabStop) this.#tabStop.tabStop = false;
        this.#tabStop = row;
        row.tabStop = true;
    }

    #focus(row) {
        if (!row) return;
        this.#setTabStop(row);
        row.focus();
    }

    #parent(index) {
        const { depth } = this.treeRows[index];
        return this.treeRows.slice(0, index).findLast((row) => row.depth < depth);
    }

    keys = new Binding({
        events: {
            keydown(event) {
                const rows = this.treeRows;
                const row = this.#tabStop;
                const index = row ? rows.indexOf(row) : -1;
                if (index < 0 || event.ctrlKey || event.altKey || event.metaKey) return;

                switch (event.key) {
                    case 'ArrowDown': this.#focus(rows[index + 1]); break;
                    case 'ArrowUp': this.#focus(rows[index - 1]); break;
                    case 'Home': this.#focus(rows[0]); break;
                    case 'End': this.#focus(rows[rows.length - 1]); break;
                    case 'ArrowRight':
                        if (row.directory && !row.expanded) this.#expand(row);
                        else if (row.directory && this.#childCount(index)) this.#focus(rows[index + 1]);
                        break;
                    case 'ArrowLeft':
                        if (row.expanded) this.#collapse(row);
                        else this.#focus(this.#parent(index));
                        break;
                    case 'Enter':
                    case ' ': this.#activate(row); break;
                    default: return;
                }

                event.preventDefault();
            },
        },
    });
}
