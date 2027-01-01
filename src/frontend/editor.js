import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

// The open files, of which one at most is shown, or a hint if none is.
export class Editor {

    openFiles = [];

    hint = 'Open a folder to start editing';

    #current = null;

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
        if (this.#current) {
            this.#current.shown = false;
        }

        this.#current = file;
        file.shown = true;
        this.hint = '';
    }

    // Closes every file, for another folder.
    clear() {
        if (this.#current) {
            this.#current.shown = false;
        }

        this.#current = null;
        this.openFiles.splice(0, this.openFiles.length);
        this.hint = 'Choose a file to edit';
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
