// The changes made to a text, to undo and redo. WebKit has a history of its own,
// but only one for the whole page, so it would undo changes to files that are
// not shown.
//
// Selections are [start, end].
export class History {

    // Each is { start, removed, inserted, before, after }: at `start`,
    // `inserted` took the place of `removed`, and the selection went from
    // `before` to `after`.
    #undone = [];

    #done = [];

    // The kind of the last change, if another may join it.
    #kind = null;

    // Notes that `from` became `to`. A change joins the one before, to be undone
    // with it, if both are of the same `kind`, not null, and the selection has
    // not moved in between.
    record(from, to, before, after, kind = null) {
        if (from === to) return;

        const last = this.#done.at(-1);
        this.#undone = [];

        if (last && kind && kind === this.#kind && same(last.after, before)) {
            this.#done.pop();
            from = replace(from, last.start, last.inserted, last.removed);
            before = last.before;
        }

        // Joined changes can cancel out, which leaves none to join.
        if (from === to) {
            this.endStep();
        }
        else {
            this.#done.push({ ...difference(from, to), before, after });
            this.#kind = kind;
        }
    }

    // Has the next change begin a step of its own.
    endStep() {
        this.#kind = null;
    }

    // What to do to the text to undo the last change, or null if there is none:
    // { start, end, text, selection }, to put `text` between `start` and `end`.
    undo() {
        const change = this.#done.pop();
        this.endStep();
        if (!change) return null;

        this.#undone.push(change);
        const { start, removed, inserted, before } = change;
        return { start, end: start + inserted.length, text: removed, selection: before };
    }

    // The same, to redo the change undone last.
    redo() {
        const change = this.#undone.pop();
        this.endStep();
        if (!change) return null;

        this.#done.push(change);
        const { start, removed, inserted, after } = change;
        return { start, end: start + removed.length, text: inserted, selection: after };
    }
}

function same([start, end], [otherStart, otherEnd]) {
    return start === otherStart && end === otherEnd;
}

function replace(text, start, old, replacement) {
    return text.slice(0, start) + replacement + text.slice(start + old.length);
}

// The one replacement that makes `from` into `to`.
export function difference(from, to) {
    const shorter = Math.min(from.length, to.length);
    let start = 0;

    while (start < shorter && from[start] === to[start]) {
        start++;
    }

    let end = 0;

    while (end < shorter - start && from[from.length - 1 - end] === to[to.length - 1 - end]) {
        end++;
    }

    return {
        start,
        removed: from.slice(start, from.length - end),
        inserted: to.slice(start, to.length - end),
    };
}
