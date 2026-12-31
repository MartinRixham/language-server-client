// What a directory shows for the changes inside it, the most telling last.
const PRECEDENCE = ['untracked', 'added', 'staged', 'modified', 'conflicted'];

// Those that hold for everything inside a directory that has them.
const INHERITED = new Set(['untracked', 'ignored']);

// Those with something for git to put back. A deleted file has no row, but the
// directory it was in shows as modified.
const REVERTIBLE = new Set(['added', 'staged', 'modified', 'conflicted']);

export function canRevert(status) {
    return REVERTIBLE.has(status);
}

function parentOf(path) {
    return path.slice(0, path.lastIndexOf('/'));
}

// The Git status of every file and directory in a folder, from the entries that
// the launcher's gitStatus gives.
export class GitStatus {

    #own = new Map();

    // For directories, from what is inside them.
    #inside = new Map();

    constructor(entries = []) {
        for (const { path, status } of entries) {
            this.#own.set(path, status);

            if (status !== 'ignored') {
                this.#mark(parentOf(path), status === 'deleted' ? 'modified' : status);
            }
        }
    }

    // The same, but with the entries that gitStatus gave for some paths alone in
    // place of what there was for those.
    with(paths, entries) {
        const own = new Map(this.#own);

        for (const path of paths) {
            own.delete(path);
        }

        for (const { path, status } of entries) {
            own.set(path, status);
        }

        return new GitStatus([...own].map(([path, status]) => ({ path, status })));
    }

    // Marks a directory, and all those it is in.
    #mark(directory, status) {
        for (let path = directory; path; path = parentOf(path)) {
            // Then so do those it is in.
            if (PRECEDENCE.indexOf(this.#inside.get(path)) >= PRECEDENCE.indexOf(status)) break;

            this.#inside.set(path, status);
        }
    }

    // Null if nothing has changed.
    of(path) {
        return this.#own.get(path) ?? this.#inside.get(path) ?? this.#inherited(path);
    }

    #inherited(path) {
        for (let parent = parentOf(path); parent; parent = parentOf(parent)) {
            const status = this.#own.get(parent);

            if (INHERITED.has(status)) {
                return status;
            }
        }

        return null;
    }
}

const PROBLEMS = { error: 'has errors', warning: 'has warnings', info: 'has notes' };

// Colours a row of the tree by its status, and underlines it for the worst problem
// in it, if any. Its tooltip also names them.
export function showStatus(element, name, status, problem) {
    const notes = [status, PROBLEMS[problem]].filter(Boolean).join(', ');

    element.dataset.status = status ?? '';
    element.dataset.problem = problem ?? '';
    element.title = notes ? `${name} (${notes})` : name;
}
