import { askToSave } from './questions.js';

// How long the user must stop typing for before changes save themselves.
const AUTO_SAVE_DELAY = 1000;

const modified = (files) => [...files].filter((file) => file.modified);

// Saves the files it is given, where they have changes: when the user asks, by
// themselves where that is safe, and before they would be lost.
export class Saver {

    #toasts;

    #onSaved;

    #onError;

    #settling = false;

    #autoSaves = false;

    #autoSaveTimer = null;

    // The files that could not save themselves, which the user has been told.
    #unsaveable = new Set();

    // onSaved(file, overwritten) is called once a file is saved, and
    // onError(error, name) if one could not be.
    constructor(toasts, onSaved, onError) {
        this.#toasts = toasts;
        this.#onSaved = onSaved;
        this.#onError = onError;
    }

    // Starts again for another folder. Its files save themselves only if it is in a
    // repository.
    openFolder({ repository }) {
        clearTimeout(this.#autoSaveTimer);
        this.#autoSaves = !!repository;
        this.#unsaveable.clear();
    }

    // Has changes to the files save themselves once the user stops typing.
    edited(files) {
        if (this.#autoSaves) {
            clearTimeout(this.#autoSaveTimer);
            this.#autoSaveTimer = setTimeout(() => this.flush(files), AUTO_SAVE_DELAY);
        }
    }

    // Saves now what would save itself soon.
    async flush(files) {
        if (!this.#autoSaves) return;

        clearTimeout(this.#autoSaveTimer);

        for (const file of modified(files)) {
            // Every pause in typing tries again, but only the first failure
            // is worth a toast.
            if (!await this.#save(file, false, this.#unsaveable.has(file))) {
                this.#unsaveable.add(file);
            }
        }
    }

    // Saves the file, if it has changes.
    async save(file) {
        if (file.modified) {
            await this.#save(file);
        }
    }

    // Whether the file was saved. If not, says why unless `quiet`.
    async #save(file, overwrite = false, quiet = false) {
        try {
            if (await file.save(overwrite)) {
                this.#unsaveable.delete(file);
                this.#onSaved(file, overwrite);
                return true;
            }

            if (!quiet) {
                this.#toasts.addToast(`${file.name} has changed on disk`, 'Overwrite',
                    () => this.#save(file, true), 0);
            }
        }
        catch (e) {
            if (!quiet) {
                this.#onError(e, file.name);
            }
        }
        return false;
    }

    // Whether the files have no changes left that the user wants: they were
    // saved, or the user chose to lose them.
    async settle(files) {
        if (!modified(files).length) {
            return true;
        }

        if (this.#settling) {
            return false;
        }

        this.#settling = true;

        try {
            await this.flush(files);

            // Asks even so about any that could not save themselves, or there
            // would be no way to discard them.
            const unsaved = modified(files);

            if (!unsaved.length) {
                return true;
            }

            const answer = await askToSave(unsaved.map((file) => file.name));
            if (answer === 'discard') return true;
            if (answer !== 'save') return false;

            let saved = true;

            for (const file of unsaved) {
                saved = await this.#save(file) && saved;
            }

            return saved;
        }
        finally {
            this.#settling = false;
        }
    }
}
