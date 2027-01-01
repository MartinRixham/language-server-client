import { worstOf } from './problems.js';

// How long the user must stop typing for before a file is checked again.
const CHECK_DELAY = 300;

// Has the launcher's language servers look for problems in the open files, and
// shows them there, and find where what is in them is used and defined, and its type.
// There may be no server for a file, and so none to show.
export class ProblemChecker {

    #folder = null;

    // By path: { file, version, contents, timer }, with what the server was last
    // given, and the timer for giving it more.
    #checks = new Map();

    #listening = false;

    #onChecked;

    #onNotice;

    // onChecked(path, severity) is called with that of the worst problem in a
    // file, or null if it has none, each time a server has looked, and
    // onNotice(text) with what the user is to know of the servers.
    constructor(onChecked, onNotice) {
        this.#onChecked = onChecked;
        this.#onNotice = onNotice;
    }

    // Forgets the files of any folder before.
    openFolder(folder) {
        for (const { timer } of this.#checks.values()) {
            clearTimeout(timer);
        }

        this.#checks.clear();
        this.#folder = folder;
        this.#call('stopServers');

        if (!this.#listening) {
            this.#listening = true;
            this.#listen();
            this.#listenForNotices();
        }
    }

    // Checks a file, for the first time or because others may have changed. Does
    // nothing if no folder is open, as a server needs one to look in. If the user has
    // just gone to it, `mayOffer` has its server offered again if they declined it.
    check(file, mayOffer = false) {
        if (this.#folder === null) return;

        const check = this.#checks.get(file.path);

        if (check) {
            this.#sendChange(check);
        }
        else {
            this.#checks.set(file.path, { file, version: 1, contents: file.contents, timer: null });
        }

        const { version, contents } = this.#checks.get(file.path);
        this.#call('openDocument', this.#folder, file.path, version, contents, mayOffer);
        this.#askWhatItFinds(file);
    }

    async #askWhatItFinds(file) {
        const [usages, definitions, types] = await Promise.all([
            this.#call('findsUsages', file.path),
            this.#call('findsDefinitions', file.path),
            this.#call('findsTypes', file.path),
        ]);
        file.canFindUsages = !!usages;
        file.canFindDefinitions = !!definitions;
        file.canFindTypes = !!types;
    }

    // The name of the language that the user is to be offered a server for, for a file
    // that is checked, or null. Waits until that is known.
    serverOffer(file) {
        return this.#call('serverOffer', file.path);
    }

    answerServerOffer(file, agreed) {
        return this.#call('answerServerOffer', file.path, agreed);
    }

    // Where what is at a line and column, from 0, of a file is used, as the
    // launcher gives it.
    findUsages(file, line, column) {
        return this.#find('findUsages', file, line, column);
    }

    // The same, for where it is defined.
    findDefinitions(file, line, column) {
        return this.#find('findDefinitions', file, line, column);
    }

    // The type of what is there, as code, or null if it has none or that fails.
    findType(file, line, column) {
        this.#sendChange(this.#checks.get(file.path));

        return this.#call('findType', file.path, line, column);
    }

    #find(name, file, line, column) {
        // The place is in the text as it is now.
        this.#sendChange(this.#checks.get(file.path));

        return app.api.call(name, this.#folder, file.path, line, column);
    }

    // Checks a file once the user stops typing in it.
    edited(file) {
        const check = this.#checks.get(file.path);

        if (check) {
            clearTimeout(check.timer);
            check.timer = setTimeout(() => this.#sendChange(check), CHECK_DELAY);
        }
    }

    saved(file) {
        const check = this.#checks.get(file.path);

        if (check) {
            this.#sendChange(check);
            this.#call('saveDocument', file.path);
        }
    }

    #sendChange(check) {
        clearTimeout(check.timer);
        const { path, contents } = check.file;

        if (contents !== check.contents) {
            check.contents = contents;
            check.version++;
            this.#call('changeDocument', path, check.version, contents);
        }
    }

    async #listen() {
        for (;;) {
            const found = await this.#call('nextProblems');
            if (!found) break;

            for (const { path, version, problems } of found) {
                // Or nothing would be shown in any file again.
                try {
                    this.#show(path, version, problems);
                }
                catch (error) {
                    console.warn(`Showing the problems in ${path}: ${error?.message ?? error}`);
                }
            }
        }

        this.#listening = false;
    }

    async #listenForNotices() {
        for (;;) {
            const notices = await this.#call('nextNotices');
            if (!notices) break;

            notices.forEach((notice) => this.#onNotice(notice));
        }
    }

    #show(path, version, problems) {
        const check = this.#checks.get(path);

        // Those of an older version are out of place, and there will be others.
        if (check?.version === version) {
            check.file.showProblems(problems, check.contents);
            this.#onChecked(path, worstOf(problems.map(({ severity }) => severity)));
        }
    }

    // What the launcher returns, or null if it fails, which is not worth a toast.
    async #call(name, ...args) {
        try {
            return await app.api.call(name, ...args);
        }
        catch (error) {
            console.warn(`${name}: ${error?.message ?? error}`);
            return null;
        }
    }
}
