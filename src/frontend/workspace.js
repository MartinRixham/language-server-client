import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';
import { ToastOverlay } from './lib/toast-overlay.js';

import { FileTree } from './file-tree.js';
import { split } from './matches.js';
import { OpenFile } from './open-file.js';
import { ProblemChecker } from './problem-checker.js';
import { SidebarEdge } from './sidebar-edge.js';
import { SnippetList } from './snippet-list.js';
import { Trail } from './trail.js';
import { Usages } from './usages.js';

// How long the user must stop typing for before changes save themselves.
const AUTO_SAVE_DELAY = 1000;

export class Workspace {

    toasts = new ToastOverlay();

    fileTree = new FileTree((path, name) => this.open(path, name), (error) => this.#report(error),
        (path, name) => this.revert(path, name));

    sidebarEdge = new SidebarEdge();

    openFiles = [];

    usages = new Usages(
        new SnippetList((path, name, place) => this.open(path, name, place), () => this.#closeUsages()));

    hint = 'Open a folder to start editing';

    #header;

    #current = null;

    // The file chosen last, which may still be loading.
    #wanted = null;

    #trail = new Trail();

    // How many times the user asked where a symbol is used or defined.
    #lookups = 0;

    #problems = new ProblemChecker((path, severity) => this.fileTree.setProblem(path, severity));

    #settling = false;

    #autoSaves = false;

    #autoSaveTimer = null;

    // The files that could not save themselves, which the user has been told.
    #unsaveable = new Set();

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

    // Opens the folder used last time, with the side bar as wide as it was.
    async restore() {
        this.sidebarEdge.restore();

        const folder = await app.api.call('lastFolder');

        if (folder) {
            await this.#openFolder(folder);
        }
    }

    // Shows what has changed on disk, and in Git, since it was last looked at.
    refresh() {
        this.fileTree.refresh();
        this.#current?.refreshStatus();

        if (this.#current) {
            this.#problems.check(this.#current);
        }
    }

    // Shows what has changed now that a file is saved. If it was overwritten, it
    // may have been gone from the disk, and so from the tree.
    #refreshSaved(file, overwritten) {
        if (overwritten) {
            this.fileTree.refresh();
        }
        else {
            this.fileTree.refreshFile(file.path);
        }

        this.#problems.saved(file);

        if (file === this.#current) {
            file.refreshStatus();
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
        clearTimeout(this.#autoSaveTimer);
        this.#autoSaves = !!folder.repository;
        this.#unsaveable.clear();
        this.#trail.clear();
        this.#show(null);
        this.openFiles.splice(0, this.openFiles.length);
        this.#problems.openFolder(folder.path);
        this.#filesChanged();
        this.hint = 'Choose a file to edit';
        await this.fileTree.openFolder(folder);
    }

    // Opens a file, with the { line, column, length } of `place` selected if it
    // is given. Whether it did, and no other was chosen meanwhile.
    async open(path, name, place = null) {
        this.#wanted = path;

        let file = this.#find(path);
        if (!file) {
            let contents;
            try {
                contents = await app.api.call('readFile', path);
            }
            catch (e) {
                this.#report(e, name);
                return false;
            }

            // Another file, or folder, was chosen while this one loaded.
            if (this.#wanted !== path) return false;

            file = this.#find(path);
            if (!file) {
                file = new OpenFile(path, name, contents, {
                    onModified: (changed) => this.#fileChanged(changed),
                    onEdited: () => this.#fileEdited(file),
                    onMoved: (from, to) => this.#trail.edited(file, from, to),
                    onFindUsages: (symbol, line, column) => this.#findUsages(file, symbol, line, column),
                    onGoToDefinition: (symbol, line, column) => this.#goToDefinition(file, symbol, line, column),
                });
                this.openFiles.push(file);
            }
        }

        this.#leavePlace();
        this.#trail.visit(file, !!place && !file.isAt(place.line, place.column, place.length));
        this.#show(file);

        if (place) {
            file.goTo(place.line, place.column, place.length);
        }
        else {
            file.focus();
        }

        return true;
    }

    // Gives the focus to the usages, if they are shown, or else to the file being
    // edited, if any.
    focus() {
        if (this.usages.shown) {
            this.usages.focus();
        }
        else {
            this.#current?.focus();
        }
    }

    #findUsages(file, symbol, line, column) {
        this.#lookups++;
        this.usages.find(symbol, this.fileTree.path, () => this.#problems.findUsages(file, line, column));
    }

    // Opens where a symbol is defined, or lists the places if there are many.
    async #goToDefinition(file, symbol, line, column) {
        const lookup = ++this.#lookups;
        const wanted = this.#wanted;
        let found = null;
        let error = null;

        try {
            found = await this.#problems.findDefinitions(file, line, column);
        }
        catch (e) {
            error = e;
        }

        // The user has asked for something else, or gone elsewhere, meanwhile.
        if (lookup !== this.#lookups || wanted !== this.#wanted || file !== this.#current) return;

        if (error) {
            this.#report(error);
            return;
        }

        const places = found.files.flatMap(({ name, snippets }) =>
            snippets.flatMap(({ matches }) => matches.map((match) => ({ name, match }))));

        if (!places.length) {
            this.toasts.addToast(`No definition of ${symbol} found`);
        }
        else if (places.length > 1) {
            this.usages.show(`Definitions of ${symbol}`, found, this.fileTree.path);
        }
        else {
            const [{ name, match }] = places;
            // It is a whole path if it is outside the folder.
            const path = name.startsWith('/') ? name : `${this.fileTree.path}/${name}`;
            await this.open(path, split(name).name, match);
        }
    }

    #closeUsages() {
        this.usages.close();
        this.focus();
    }

    // Shows where the user was before this, in this file or another.
    back() {
        this.#leavePlace();
        this.#revisit(this.#trail.back());
    }

    forward() {
        this.#leavePlace();
        this.#revisit(this.#trail.forward());
    }

    // Notes where the user is, to come back to.
    #leavePlace() {
        if (this.#current) {
            this.#trail.leave(this.#current.place);
        }
    }

    #revisit(step) {
        if (!step) return;

        const { file, place } = step;
        // Rather than any file that is still loading.
        this.#wanted = file.path;
        this.#show(file);
        file.goToPlace(place);
    }

    #find(path) {
        return [...this.openFiles].find((file) => file.path === path);
    }

    #show(file) {
        this.usages.close();

        if (this.#current) {
            this.#current.shown = false;
        }

        this.#current = file;
        if (file) {
            file.shown = true;
            file.refreshStatus();
            this.#problems.check(file);
            this.hint = '';
        }
        this.fileTree.select(file?.path ?? null);
        this.#header.show(file?.name, !!file?.modified);
        this.#header.showTrail(this.#trail.canGoBack, this.#trail.canGoForward);
    }

    #fileChanged(file) {
        this.fileTree.setModified(file.path, file.modified);

        if (file === this.#current) {
            this.#header.show(file.name, file.modified);
        }

        this.#filesChanged();
    }

    #fileEdited(file) {
        this.#problems.edited(file);

        if (this.#autoSaves) {
            clearTimeout(this.#autoSaveTimer);
            this.#autoSaveTimer = setTimeout(() => this.#autoSave(), AUTO_SAVE_DELAY);
        }
    }

    // Saves now what would save itself soon.
    async flush() {
        if (this.#autoSaves) {
            await this.#autoSave();
        }
    }

    async #autoSave() {
        clearTimeout(this.#autoSaveTimer);

        for (const file of this.#modifiedFiles()) {
            // Every pause in typing tries again, but only the first failure
            // is worth a toast.
            if (!await this.#saveFile(file, false, this.#unsaveable.has(file))) {
                this.#unsaveable.add(file);
            }
        }
    }

    // Has the launcher keep the window open if there are changes to lose.
    #filesChanged() {
        app.api.call('setModified', this.#modifiedFiles().length > 0);
    }

    #modifiedFiles() {
        return [...this.openFiles].filter((file) => file.modified);
    }

    // Not in a file that is out of sight.
    undo() {
        if (!this.usages.shown) {
            this.#current?.undo();
        }
    }

    redo() {
        if (!this.usages.shown) {
            this.#current?.redo();
        }
    }

    async save() {
        if (this.#current?.modified) {
            await this.#saveFile(this.#current);
        }
    }

    // Whether the file was saved. If not, says why unless `quiet`.
    async #saveFile(file, overwrite = false, quiet = false) {
        try {
            if (await file.save(overwrite)) {
                this.#unsaveable.delete(file);
                this.#refreshSaved(file, overwrite);
                return true;
            }

            if (!quiet) {
                this.toasts.addToast(`${file.name} has changed on disk`, 'Overwrite',
                    () => this.#saveFile(file, true), 0);
            }
        }
        catch (e) {
            if (!quiet) {
                this.#report(e, file.name);
            }
        }
        return false;
    }

    // Has git put a file or directory back to how it was last committed, if the
    // user agrees.
    async revert(path, name) {
        try {
            if (!await app.api.call('askToRevert', name)) return;

            // Or changes still to be saved would come back after it.
            if (this.#autoSaves) {
                await this.#autoSave();
            }

            await app.api.call('gitRevert', path);
        }
        catch (e) {
            this.#report(e, name);
        }

        // Even if it failed, as it may have done some of it.
        await this.#reloadInside(path);
        this.refresh();
    }

    // Shows what is now on disk in the open files at the path, or inside it.
    async #reloadInside(path) {
        const files = [...this.openFiles].filter((file) =>
            file.path === path || file.path.startsWith(`${path}/`));

        for (const file of files) {
            try {
                await file.reload();
                this.#problems.edited(file);
            }
            catch (e) {
                this.#report(e, file.name);
            }
        }
    }

    // Whether there are no changes left that the user wants: they were
    // saved, or the user chose to lose them.
    async #settleChanges() {
        if (!this.#modifiedFiles().length) {
            return true;
        }

        if (this.#settling) {
            return false;
        }

        this.#settling = true;

        try {
            if (this.#autoSaves) {
                await this.#autoSave();
            }

            // Asks even so about any that could not save themselves, or there
            // would be no way to discard them.
            const files = this.#modifiedFiles();

            if (!files.length) {
                return true;
            }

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
            this.#settling = false;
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
