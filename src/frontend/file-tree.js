import { Binding, Text } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';
import { Menu } from './lib/menu.js';
import { ToggleButton } from './lib/toggle-button.js';
import { openContextMenu } from './lib/context-menu.js';

import { DirectoryRow } from './directory-row.js';
import { FileRow } from './file-row.js';
import { canRevert, GitStatus } from './git-status.js';
import { worstOf } from './problems.js';

// Git's own files, such as .gitignore, can change the status of others.
const GITS_OWN = /\/\.git[^/]*$/;

// Sets a row's property only if it differs, as setting it to the same still
// takes time, which adds up over all the rows.
function update(row, property, value) {
    if (row[property] !== value) {
        row[property] = value;
    }
}

// The path that Git's status of a row is for. Where directories share a row, that is
// the outermost, as a file may have been deleted from any of them.
const statusPath = (row) => row.top ?? row.path;

export class FileTree {

    folder = '';

    treeRows = [];

    // Leaves only what has changed, and the directories it is in.
    changesFilter = new ToggleButton('Show Only Changed Files', 'actions/document-edit-symbolic.svg',
        () => this.#applyFilter(), false, ['flat']);

    #onOpen;

    #onError;

    #onRevert;

    #selected = null;

    // The row that has the focus, or gets it when the tree does.
    #current = null;

    #modified = new Set();

    // The severity of the worst problem in each file that has any, by path.
    #problems = new Map();

    #path = null;

    // How far down it has scrolled, to go back to when it is put back on the page.
    #scrollTop = 0;

    // Whether treeRows has been read, though there may be none.
    #filled = false;

    #gitStatus = new GitStatus();

    #refreshing = false;

    // Whether something may have changed since the refresh under way began.
    #stale = false;

    // The files that have been saved since then.
    #staleFiles = new Set();

    constructor(onOpen, onError, onRevert) {
        this.#onOpen = onOpen;
        this.#onError = onError;
        this.#onRevert = onRevert;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/file-tree.html');
    }

    // The path of the folder that is open, or null.
    get path() {
        return this.#path;
    }

    folderName = new Text(() => this.folder);

    tree = new Binding({
        init(element) {
            const top = this.#scrollTop;

            // It has its rows by then.
            requestAnimationFrame(() => { element.scrollTop = top; });
        },
        events: {
            scroll(_, element) { this.#scrollTop = element.scrollTop; },
            focusin({ target }) {
                const row = [...this.#allRows()].find((found) => found.isAt(target));

                if (row) {
                    this.#setCurrent(row);
                }
            },
            keydown(event) { this.#keyDown(event); },
            contextmenu(event) { this.#openMenu(event); },
        },
    });

    #openMenu(event) {
        const element = event.target.closest('.tree-row');
        const row = [...this.#allRows()].find((found) => found.isAt(element));

        if (!row || !canRevert(row.status)) return;

        event.preventDefault();

        const menu = new Menu([[
            { label: 'Revert Changes…', action: () => this.#onRevert(statusPath(row), row.name) },
        ]]);
        openContextMenu(menu, event.clientX, event.clientY);
    }

    #keyDown(event) {
        if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;

        const rows = [...this.#allRows()].filter((row) => !row.hidden);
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
        this.#filled = false;
        this.#scrollTop = 0;
        this.#modified.clear();
        this.#problems.clear();
        this.#gitStatus = new GitStatus();
        this.#staleFiles.clear();
        this.treeRows.splice(0, this.treeRows.length);

        // The rows need not wait for it, as it can be slow.
        this.refresh();

        await this.#load(path, 0, (rows) => {
            // Unless yet another folder was opened meanwhile.
            if (this.#path === path && !this.#filled) {
                this.#filled = true;
                this.treeRows.push(...rows);

                if (rows.length) {
                    this.#setCurrent(rows.find((row) => !row.hidden) ?? rows[0]);
                }
            }
        });
    }

    // Selects the file's row, and shows it, opening the directories it is in.
    // Null selects none.
    async select(path) {
        this.#selected = path;

        for (const row of this.#allRows()) {
            update(row, 'selected', row.path === path);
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
                // Tab could not stop at a row that is hidden.
                if (!row.hidden) {
                    this.#setCurrent(row);
                    row.reveal();
                }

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

        if (!this.changesFilter.active) return;

        if (modified) {
            this.#applyFilter();
        }
        else {
            // If it was saved, git has yet to say that it has changed, and the
            // row should not vanish until then.
            this.refreshFile(path);
        }
    }

    // Notes the severity of the worst problem in a file, or null if it has none.
    setProblem(path, severity) {
        if (severity) {
            this.#problems.set(path, severity);
        }
        else {
            this.#problems.delete(path);
        }

        for (const row of this.#allRows()) {
            update(row, 'problem', this.#problemIn(row.path));
        }
    }

    // The worst in a file, or in all that are in a directory.
    #problemIn(path) {
        return worstOf([...this.#problems]
            .filter(([file]) => file === path || file.startsWith(`${path}/`))
            .map(([, severity]) => severity));
    }

    // Hides the rows that the filter leaves out. Directories stay open or closed
    // as they were.
    #applyFilter() {
        for (const row of this.#allRows()) {
            update(row, 'hidden', this.#leavesOut(row));
        }

        this.#keepTabStop();
    }

    // Moves the tab stop to the first row if its own is hidden or gone.
    #keepTabStop() {
        const shown = [...this.#allRows()].filter((row) => !row.hidden);

        if (shown.length && !shown.includes(this.#current)) {
            this.#setCurrent(shown[0]);
        }
    }

    #leavesOut(row) {
        if (!this.changesFilter.active) return false;

        const { path } = row;
        const status = this.#gitStatus.of(statusPath(row));
        const changed = status !== null && status !== 'ignored';

        return !changed && !this.#modified.has(path) && !this.#hasModifiedInside(path);
    }

    // Whether a file in the directory has unsaved changes.
    #hasModifiedInside(directory) {
        return [...this.#modified].some((path) => path.startsWith(`${directory}/`));
    }

    // Looks again at which files there are, and has git look at what has
    // changed. It runs once at a time, and once
    // more if asked meanwhile.
    refresh() {
        this.#stale = true;

        return this.#catchUp();
    }

    // Has git look again at only a file that was saved, which is quicker.
    refreshFile(path) {
        this.#staleFiles.add(path);

        return this.#catchUp();
    }

    async #catchUp() {
        if (this.#refreshing || this.#path === null) return;

        this.#refreshing = true;

        while (this.#stale || this.#staleFiles.size) {
            const files = [...this.#staleFiles];
            this.#staleFiles.clear();

            if (this.#stale) {
                this.#stale = false;
                await Promise.all([this.#readStatus(this.#path), this.#reread(this.#path)]);
            }
            else if (!await this.#readFileStatus(this.#path, files)) {
                this.#stale = true;
            }
        }

        this.#refreshing = false;
    }

    // Adds rows for what is new in the folder, and removes those of what is
    // gone, in every directory that is open. The others are read when opened.
    async #reread(path) {
        await this.#rereadInto(path, 0, () => (this.#path === path && this.#filled ? this.treeRows : null));
        this.#keepTabStop();
    }

    // rowsNow() gives the directory's rows, or null if it has not got them.
    async #rereadInto(path, depth, rowsNow) {
        if (!rowsNow()) return;

        let entries;
        try {
            entries = await app.api.call('listDirectory', path);
        }
        catch {
            // It may be gone, in which case so is its row, from the directory
            // it was in.
            return;
        }

        // It may have been closed meanwhile.
        const rows = rowsNow();
        if (!rows) return;

        const kept = new Set(rows);
        const opened = this.#merge(rows, entries, depth);

        await Promise.all([...rows].filter((row) => row.children).map((row) => (kept.has(row)
            ? this.#rereadInto(row.path, depth + 1, () => (row.filled ? row.children : null))
            : this.#reopen(row, opened))));
    }

    // Opens a new row, and those inside it, if what they stand for was open. What
    // comes or goes in a directory can split a row that several share, or join them.
    async #reopen(row, opened) {
        if (!opened.some((path) => path === row.path || path.startsWith(`${row.path}/`))) return;

        await row.expand();
        await Promise.all([...row.children].filter((child) => child.children)
            .map((child) => this.#reopen(child, opened)));
    }

    // Makes the rows those of the entries, leaving alone any that already are,
    // with what is open inside them. Both are in the same order. Returns the paths
    // of the open directories whose rows it removed.
    #merge(rows, entries, depth) {
        const directories = new Map(entries.map((entry) => [entry.path, entry.directory]));
        const opened = [];

        for (let i = rows.length - 1; i >= 0; i--) {
            // A file may also have become a directory, or the other way round.
            if (directories.get(rows[i].path) !== !!rows[i].children) {
                opened.push(...[...this.#allRows([rows[i]])].filter((row) => row.expanded).map((row) => row.path));
                rows.splice(i, 1);
            }
        }

        entries.forEach((entry, i) => {
            if (rows[i]?.path !== entry.path) {
                rows.splice(i, 0, this.#createRow(entry, depth));
            }
        });

        return opened;
    }

    // Resolves to whether that was enough, or everything has to be looked at.
    async #readFileStatus(folder, files) {
        const rows = new Set([...this.#allRows()].map((row) => row.path));

        // One without a row may be new.
        if (files.some((file) => GITS_OWN.test(file) || !rows.has(file))) return false;

        let entries;
        try {
            entries = await app.api.call('gitStatus', folder, files);
        }
        catch {
            return false;
        }

        // Another folder was opened meanwhile.
        if (folder !== this.#path) return true;

        // One that git says nothing of may be as it was committed, or be in a
        // submodule, which then has a status of its own.
        const found = (file) => entries.some(({ path }) => file === path || file.startsWith(`${path}/`));
        if (!files.every(found)) return false;

        this.#showStatus(this.#gitStatus.with(files, entries));

        return true;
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

        this.#showStatus(new GitStatus(entries));
    }

    #showStatus(gitStatus) {
        this.#gitStatus = gitStatus;

        for (const row of this.#allRows()) {
            update(row, 'status', this.#gitStatus.of(statusPath(row)));
        }

        this.#applyFilter();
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

        add(entries.map((entry) => this.#createRow(entry, depth)));

        return true;
    }

    #createRow(entry, depth) {
        const row = entry.directory
            ? new DirectoryRow(entry, depth, (...args) => this.#load(...args))
            : new FileRow(entry, depth, () => this.#onOpen(entry.path, entry.name));

        row.selected = row.path === this.#selected;
        row.modified = this.#modified.has(row.path);
        row.status = this.#gitStatus.of(statusPath(row));
        row.problem = this.#problemIn(row.path);
        row.hidden = this.#leavesOut(row);

        return row;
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
