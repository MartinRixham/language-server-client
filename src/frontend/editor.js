import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { ServerOffer } from './server-offer.js';

// The open files, of which one at most is shown, or a hint if none is.
export class Editor {

    openFiles = [];

    hint = 'Open a folder to start editing';

    serverOffer = new ServerOffer();

    #current = null;

    #saver;

    constructor(saver) {
        this.#saver = saver;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/editor.html');
    }

    // The file that is shown, or null.
    get current() {
        return this.#current;
    }

    get modifiedFiles() {
        return [...this.openFiles].filter((file) => file.modified);
    }

    find(path) {
        return [...this.openFiles].find((file) => file.path === path);
    }

    // The open files at the path, or inside it.
    filesIn(path) {
        return [...this.openFiles].filter((file) => file.path === path || file.path.startsWith(`${path}/`));
    }

    add(file) {
        this.openFiles.push(file);
    }

    // Shows one of the open files in place of any other.
    show(file) {
        // It is for the file before, unless this is the same.
        if (file !== this.#current) {
            this.serverOffer.hide();
        }

        if (this.#current) {
            this.#current.shown = false;
        }

        this.#current = file;
        file.shown = true;
        this.hint = '';
    }

    // Closes every file, for another folder.
    openFolder(folder) {
        this.#saver.openFolder(folder);

        if (this.#current) {
            this.#current.shown = false;
        }

        this.#current = null;
        this.serverOffer.hide();
        this.openFiles.splice(0, this.openFiles.length);
        this.hint = 'Choose a file to edit';
    }

    // Has changes save themselves once the user stops typing.
    edited() {
        this.#saver.edited(this.openFiles);
    }

    // Saves now what would save itself soon.
    async flush() {
        await this.#saver.flush(this.openFiles);
    }

    // Saves the file that is shown, if it has changes.
    async save() {
        if (this.#current) {
            await this.#saver.save(this.#current);
        }
    }

    // Whether there are no changes left that the user wants: they were
    // saved, or the user chose to lose them.
    async settle() {
        return this.#saver.settle(this.openFiles);
    }

    focus() {
        this.#current?.focus();
    }

    undo() {
        this.#current?.undo();
    }

    redo() {
        this.#current?.redo();
    }

    message = new Binding({
        text() { return this.hint; },
        visible() { return !!this.hint; },
    });
}
