import { Editor } from './editor.js';
import { FileTree } from './file-tree.js';
import { split } from './matches.js';
import { OpenFile } from './open-file.js';
import { ProblemChecker } from './problem-checker.js';
import { askToRevert } from './questions.js';
import { Saver } from './saver.js';
import { SnippetList } from './snippet-list.js';
import { Trail } from './trail.js';
import { Usages } from './usages.js';

export class Workspace {

    fileTree = new FileTree((path, name) => this.open(path, name), (error) => this.#report(error),
        (path, name) => this.revert(path, name));

    usages = new Usages(
        new SnippetList((path, name, place) => this.open(path, name, place), () => this.#closeUsages()));

    editor;

    #header;

    #layout;

    // The file chosen last, which may still be loading.
    #wanted = null;

    #trail = new Trail();

    // Whether the launcher is being asked for what changes on disk.
    #listening = false;

    // How many times the user asked where a symbol is used or defined.
    #lookups = 0;

    #problems = new ProblemChecker((path, severity) => this.fileTree.setProblem(path, severity),
        (notice) => this.#layout.toasts.addToast(notice));

    // Shows its file tree and editor in the layout.
    constructor(header, layout) {
        this.#header = header;
        this.#layout = layout;
        this.editor = new Editor(
            new Saver(layout.toasts, (file, overwritten) => this.#refreshSaved(file, overwritten),
                (error, name) => this.#report(error, name)));
        layout.sidebar = this.fileTree;
        layout.main = this.editor;
    }

    // Opens the folder used last time.
    async restore() {
        const folder = await app.api.call('lastFolder');

        if (folder) {
            await this.#openFolder(folder);
        }
    }

    // Shows what has changed on disk, and in Git, since it was last looked at.
    refresh() {
        return this.#refresh([...this.editor.openFiles]);
    }

    // The same, where only `files`, of those that are open, may have changed.
    async #refresh(files) {
        const { current } = this.editor;

        await Promise.all([
            this.fileTree.refresh(),
            current?.refreshStatus(),
            ...files.map((file) => this.#catchUp(file)),
        ]);

        // It may not be open any more.
        if (current && current === this.editor.current) {
            this.#problems.check(current);
        }
    }

    // Shows what is now on disk in an open file, unless it has unsaved changes.
    async #catchUp(file) {
        try {
            await file.reload(true);
        }
        catch {
            // It may be gone, and what is open is then all there is of it.
        }
    }

    // Has the launcher watch the folder, and shows what changed before it did.
    async #watch(path) {
        if (!this.#listening) {
            this.#listening = true;
            this.#listen();
        }

        try {
            await app.api.call('watchFolder', path);
        }
        catch (error) {
            // It still refreshes when the window gets the focus.
            console.warn(`watching ${path}: ${error?.message ?? error}`);
            return;
        }

        if (this.fileTree.path === path) {
            this.fileTree.refresh();
        }
    }

    // Shows each change on disk as it comes.
    async #listen() {
        try {
            for (;;) {
                const paths = await app.api.call('nextChanges');
                const files = new Set(paths.flatMap((path) => this.editor.filesIn(path)));
                await this.#refresh([...files]);
            }
        }
        catch (error) {
            console.warn(`changes on disk: ${error?.message ?? error}`);
        }

        this.#listening = false;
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

        if (file === this.editor.current) {
            file.refreshStatus();
        }
    }

    async chooseFolder() {
        try {
            const folder = await app.api.call('chooseFolder');

            if (folder && await this.editor.settle()) {
                await this.#openFolder(folder);
            }
        }
        catch (e) {
            this.#report(e);
        }
    }

    // Opens what the app is given from outside, each a { path, name }. A file is
    // opened beside the folder that is open, if it is not in it, and a folder in
    // place of that one.
    async openFiles(given) {
        const files = [];
        const folders = [];

        for (const { path, name } of given) {
            if (path === null) {
                this.#report('Not on this computer', name);
                continue;
            }

            const folder = await app.api.call('folderAt', path);

            if (folder) {
                folders.push(folder);
            }
            else {
                files.push({ path, name });
            }
        }

        // Before the files, as it closes those of the folder before.
        if (folders.length) {
            await this.#changeFolder(folders[0]);
        }

        if (folders.length > 1) {
            this.#layout.toasts.addToast('Only one folder can be open at a time');
        }

        for (const { path, name } of files) {
            await this.open(path, name);
        }
    }

    // Opening the same one again would only close its files.
    async #changeFolder(folder) {
        if (folder.path !== this.fileTree.path && await this.editor.settle()) {
            app.api.call('keepFolder', folder.path);
            await this.#openFolder(folder);
        }
    }

    async #openFolder(folder) {
        this.#wanted = null;
        this.#trail.clear();
        this.editor.openFolder(folder);
        this.#showCurrent();
        this.#problems.openFolder(folder.path);
        this.#filesChanged();
        this.#watch(folder.path);
        await this.fileTree.openFolder(folder);
    }

    // Opens a file, with the { line, column, length } of `place` selected if it
    // is given. Whether it did, and no other was chosen meanwhile.
    async open(path, name, place = null) {
        this.#wanted = path;

        let file = this.editor.find(path);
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

            file = this.editor.find(path);
            if (!file) {
                file = new OpenFile(path, name, contents, {
                    onModified: (changed) => this.#fileChanged(changed),
                    onEdited: () => this.#fileEdited(file),
                    onMoved: (from, to) => this.#trail.edited(file, from, to),
                    onFindUsages: (symbol, line, column) => this.#findUsages(file, symbol, line, column),
                    onGoToDefinition: (symbol, line, column) => this.#goToDefinition(file, symbol, line, column),
                    findType: (line, column) => this.#problems.findType(file, line, column),
                });
                this.editor.add(file);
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

    #findUsages(file, symbol, line, column) {
        this.#lookups++;
        this.usages.find(symbol, this.fileTree.path, () => this.#problems.findUsages(file, line, column));
        this.#showMain(this.usages);
        this.usages.focus();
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
        if (lookup !== this.#lookups || wanted !== this.#wanted || file !== this.editor.current
            || this.#layout.main !== this.editor) return;

        if (error) {
            this.#report(error);
            return;
        }

        const places = found.files.flatMap(({ name, snippets }) =>
            snippets.flatMap(({ matches }) => matches.map((match) => ({ name, match }))));

        if (!places.length) {
            this.#layout.toasts.addToast(`No definition of ${symbol} found`);
        }
        else if (places.length > 1) {
            this.usages.show(`Definitions of ${symbol}`, found, this.fileTree.path);
            this.#showMain(this.usages);
            this.usages.focus();
        }
        else {
            const [{ name, match }] = places;
            // It is a whole path if it is outside the folder.
            const path = name.startsWith('/') ? name : `${this.fileTree.path}/${name}`;
            await this.open(path, split(name).name, match);
        }
    }

    // Shows the file tree and the editor, in place of anything else.
    showEditor() {
        if (this.#layout.sidebar !== this.fileTree) {
            this.#layout.sidebar = this.fileTree;
        }

        this.#showMain(this.editor);
    }

    #closeUsages() {
        this.#showMain(this.editor);
        this.editor.focus();
    }

    // Leaves it alone if it is there already, as it would be made anew.
    #showMain(main) {
        if (this.#layout.main !== main) {
            this.#layout.main = main;
        }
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
        if (this.editor.current) {
            this.#trail.leave(this.editor.current.place);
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

    #show(file) {
        this.editor.show(file);
        file.refreshStatus();
        this.#problems.check(file, true);
        this.#offerServer(file);
        this.#showCurrent();
    }

    // Offers to download the language server for the file that is shown, if it has to be.
    async #offerServer(file) {
        const language = await this.#problems.serverOffer(file);

        // The user may have gone elsewhere meanwhile.
        if (file !== this.editor.current) return;

        if (language) {
            this.editor.serverOffer.show(language, (agreed) => {
                this.#problems.answerServerOffer(file, agreed);
                this.editor.focus();
            });
        }
        else {
            this.editor.serverOffer.hide();
        }
    }

    // Shows the editor, and which file is in it, if any, in the tree and header.
    #showCurrent() {
        const file = this.editor.current;
        this.#showMain(this.editor);
        this.fileTree.select(file?.path ?? null);
        this.#header.show(file?.name, !!file?.modified);
        this.#header.showTrail(this.#trail.canGoBack, this.#trail.canGoForward);
    }

    #fileChanged(file) {
        this.fileTree.setModified(file.path, file.modified);

        if (file === this.editor.current) {
            this.#header.show(file.name, file.modified);
        }

        this.#filesChanged();
    }

    #fileEdited(file) {
        this.#problems.edited(file);
        this.editor.edited();
    }

    // Saves now what would save itself soon.
    async flush() {
        await this.editor.flush();
    }

    // Has the window ask before it closes if there are changes to lose.
    #filesChanged() {
        app.win.confirmClose(this.editor.modifiedFiles.length ? () => this.editor.settle() : null);
    }

    // Not in a file that is out of sight.
    undo() {
        if (this.#layout.main === this.editor) {
            this.editor.undo();
        }
    }

    redo() {
        if (this.#layout.main === this.editor) {
            this.editor.redo();
        }
    }

    async save() {
        await this.editor.save();
    }

    // Has git put a file or directory back to how it was last committed, if the
    // user agrees.
    async revert(path, name) {
        try {
            if (!await askToRevert(name)) return;

            // Or changes still to be saved would come back after it.
            await this.editor.flush();
            await app.api.call('gitRevert', path);
        }
        catch (e) {
            this.#report(e, name);
        }

        // Even if it failed, as it may have done some of it.
        await this.#reloadInside(path);
        this.#refresh([]);
    }

    // Shows what is now on disk in the open files at the path, or inside it.
    async #reloadInside(path) {
        for (const file of this.editor.filesIn(path)) {
            try {
                await file.reload();
                this.#problems.edited(file);
            }
            catch (e) {
                this.#report(e, file.name);
            }
        }
    }

    #report(error, name) {
        const reason = error?.message ?? String(error);
        this.#layout.toasts.addToast(name ? `${name}: ${reason}` : reason);
    }
}
