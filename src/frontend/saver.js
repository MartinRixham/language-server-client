// How long the user must stop typing for before changes save themselves.
const AUTO_SAVE_DELAY = 1000;

// Saves the editor's files: when the user asks, by themselves where that is safe,
// and before they would be lost.
export class Saver {

    #editor;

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
    constructor(editor, toasts, onSaved, onError) {
        this.#editor = editor;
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

    // Has changes save themselves once the user stops typing.
    edited() {
        if (this.#autoSaves) {
            clearTimeout(this.#autoSaveTimer);
            this.#autoSaveTimer = setTimeout(() => this.flush(), AUTO_SAVE_DELAY);
        }
    }

    // Saves now what would save itself soon.
    async flush() {
        if (!this.#autoSaves) return;

        clearTimeout(this.#autoSaveTimer);

        for (const file of this.#editor.modifiedFiles) {
            // Every pause in typing tries again, but only the first failure
            // is worth a toast.
            if (!await this.#save(file, false, this.#unsaveable.has(file))) {
                this.#unsaveable.add(file);
            }
        }
    }

    // Saves the file that is shown, if it has changes.
    async save() {
        if (this.#editor.current?.modified) {
            await this.#save(this.#editor.current);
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

    // Whether there are no changes left that the user wants: they were
    // saved, or the user chose to lose them.
    async settle() {
        if (!this.#editor.modifiedFiles.length) {
            return true;
        }

        if (this.#settling) {
            return false;
        }

        this.#settling = true;

        try {
            await this.flush();

            // Asks even so about any that could not save themselves, or there
            // would be no way to discard them.
            const files = this.#editor.modifiedFiles;

            if (!files.length) {
                return true;
            }

            const answer = await app.api.call('askToSave', files.map((file) => file.name));
            if (answer === 'discard') return true;
            if (answer !== 'save') return false;

            let saved = true;

            for (const file of files) {
                saved = await this.#save(file) && saved;
            }

            return saved;
        }
        finally {
            this.#settling = false;
        }
    }
}
