import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';
import { ToastOverlay } from './lib/toast-overlay.js';

import { FileTree } from './file-tree.js';
import { OpenFile } from './open-file.js';

// The page below the header bar: the file tree, and the file being edited.
// Files stay open, with their unsaved changes and undo history, when
// another is chosen.
export class Workspace {

    toasts = new ToastOverlay();

    fileTree = new FileTree((path, name) => this.open(path, name), (error) => this.#report(error));

    openFiles = [];

    hint = 'Open a folder to start editing';

    #header;

    #current = null;

    // The file chosen last, which may still be loading.
    #wanted = null;

    #asking = false;

    constructor(header) {
        this.#header = header;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/workspace.html');
    }

    message = new Binding({
        text() { return this.hint; },
        visible() { return !!this.hint; },
    });

    // Opens the folder used last time.
    async restore() {
        const folder = await app.api.call('lastFolder');

        if (folder) {
            await this.#openFolder(folder);
        }
    }

    async chooseFolder() {
        try {
            const folder = await app.api.call('chooseFolder');

            if (folder && await this.#settleChanges()) {
                await this.#openFolder(folder);
            }
        }
        catch (e) {
            this.#report(e);
        }
    }

    async #openFolder(folder) {
        this.#wanted = null;
        this.#show(null);
        this.openFiles.splice(0, this.openFiles.length);
        this.#filesChanged();
        this.hint = 'Choose a file to edit';
        await this.fileTree.openFolder(folder);
    }

    async open(path, name) {
        this.#wanted = path;

        let file = this.#find(path);
        if (!file) {
            let contents;
            try {
                contents = await app.api.call('readFile', path);
            }
            catch (e) {
                this.#report(e, name);
                return;
            }

            // Another file, or folder, was chosen while this one loaded.
            if (this.#wanted !== path) return;

            file = this.#find(path);
            if (!file) {
                file = new OpenFile(path, name, contents, (changed) => this.#fileChanged(changed));
                this.openFiles.push(file);
            }
        }

        this.#show(file);
        file.focus();
    }

    #find(path) {
        return [...this.openFiles].find((file) => file.path === path);
    }

    #show(file) {
        if (this.#current) {
            this.#current.shown = false;
        }

        this.#current = file;
        if (file) {
            file.shown = true;
            this.hint = '';
        }
        this.fileTree.select(file?.path ?? null);
        this.#header.show(file?.name, !!file?.modified);
    }

    #fileChanged(file) {
        this.fileTree.setModified(file.path, file.modified);

        if (file === this.#current) {
            this.#header.show(file.name, file.modified);
        }

        this.#filesChanged();
    }

    // Has the launcher keep the window open if there are changes to lose.
    #filesChanged() {
        app.api.call('setModified', this.#modifiedFiles().length > 0);
    }

    #modifiedFiles() {
        return [...this.openFiles].filter((file) => file.modified);
    }

    async save() {
        if (this.#current?.modified) {
            await this.#saveFile(this.#current);
        }
    }

    // Whether the file was saved.
    async #saveFile(file, overwrite = false) {
        try {
            if (await file.save(overwrite)) return true;

            this.toasts.addToast(`${file.name} has changed on disk`, 'Overwrite',
                () => this.#saveFile(file, true), 0);
        }
        catch (e) {
            this.#report(e, file.name);
        }
        return false;
    }

    // Whether there are no changes left that the user wants: they were
    // saved, or the user chose to lose them.
    async #settleChanges() {
        const files = this.#modifiedFiles();

        if (!files.length) {
            return true;
        }

        if (this.#asking) {
            return false;
        }

        this.#asking = true;

        try {
            const answer = await app.api.call('askToSave', files.map((file) => file.name));
            if (answer === 'discard') return true;
            if (answer !== 'save') return false;

            let saved = true;

            for (const file of files) {
                saved = await this.#saveFile(file) && saved;
            }

            return saved;
        }
        finally {
            this.#asking = false;
        }
    }

    async close() {
        if (await this.#settleChanges()) {
            await app.api.call('setModified', false);
            app.win.close();
        }
    }

    #report(error, name) {
        const reason = error?.message ?? String(error);
        this.toasts.addToast(name ? `${name}: ${reason}` : reason);
    }
}
