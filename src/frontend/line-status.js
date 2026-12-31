import { diffLines } from './diff.js';

// The Git status of each line of a file, in the terms that the file tree has
// for whole files: 'modified' if it is not as in the index, 'staged' if it is,
// but not as last committed, 'untracked' if the file is, and 'conflicted' if it
// is between the marks that a merge leaves.
export class LineStatus {

    #conflicted;

    // The lines in the index, or null if the file is not in it.
    #index;

    // How the index differs from the last commit.
    #staged;

    // `versions` are as the launcher's gitVersions gives them.
    constructor({ head, index, conflicted }) {
        this.#conflicted = conflicted;
        this.#index = index === null ? null : linesOf(normalise(index));
        this.#staged = index === null ? [] : diffLines(linesOf(normalise(head ?? '')), this.#index);
    }

    // { lines, removed } for the text in the editor: the status of each line,
    // null if it has not changed, and a map from the index of a line to the
    // status of the lines that are gone from before it. The index is the number
    // of lines if they are gone from the end.
    of(text) {
        const current = linesOf(text);
        const lines = new Array(current.length).fill(this.#index ? null : 'untracked');
        const removed = new Map();

        if (this.#index) {
            const changes = diffLines(this.#index, current);
            this.#markStaged(changes, lines, removed);

            for (const { to } of changes) {
                mark(to, 'modified', lines, removed);
            }
        }

        if (this.#conflicted) {
            markConflicts(current, lines);
        }

        return { lines, removed };
    }

    // Marks what is staged, wherever `changes` have since left it alone.
    #markStaged(changes, lines, removed) {
        const places = placesAfter(changes, this.#index.length);

        for (const { to: [start, end] } of this.#staged) {
            if (start === end) {
                // Beside whichever of the lines around it is still there.
                const place = places[start] ?? (start > 0 && places[start - 1] !== null ? places[start - 1] + 1 : null);

                if (place !== null) {
                    removed.set(place, 'staged');
                }
            }

            for (let i = start; i < end; i++) {
                if (places[i] !== null) {
                    lines[places[i]] = 'staged';
                }
            }
        }
    }
}

// As the editor has the text of a file: its lines end in \n, but for the last.
export function normalise(text) {
    return text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

function linesOf(text) {
    return text ? text.split('\n') : [];
}

function mark([start, end], status, lines, removed) {
    if (start === end) {
        removed.set(start, status);
    }

    lines.fill(status, start, end);
}

// Where the changes put each of `count` lines, or null for those they remove.
function placesAfter(changes, count) {
    const places = new Array(count).fill(null);
    let [x, y] = [0, 0];

    for (const { from, to } of [...changes, { from: [count], to: [] }]) {
        while (x < from[0]) {
            places[x++] = y++;
        }

        [x, y] = [from[1], to[1]];
    }

    return places;
}

function markConflicts(current, lines) {
    let start = null;

    current.forEach((line, i) => {
        if (/^<{7}( |$)/.test(line)) {
            start = i;
        }
        else if (start !== null && /^>{7}( |$)/.test(line)) {
            lines.fill('conflicted', start, i + 1);
            start = null;
        }
    });
}

// HTML with as many lines as the text, to show beside it: a block for each run
// of lines with the same status, and an empty one where lines are gone.
export function statusHtml({ lines, removed }) {
    const blocks = [];
    let start = 0;

    for (let i = 0; i <= lines.length; i++) {
        const ends = i === lines.length || lines[i] !== lines[start] || removed.has(i);

        if (ends && i > start) {
            // An empty line at the end of a block would have no height.
            const space = new Array(i - start).fill(' ').join('\n');
            blocks.push(`<div data-status="${lines[start] ?? ''}">${space}</div>`);
            start = i;
        }

        if (removed.has(i)) {
            blocks.push(`<div data-removed="${removed.get(i)}"></div>`);
        }
    }

    return blocks.join('');
}
