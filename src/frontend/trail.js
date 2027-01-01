import { difference } from './history.js';

// Where the user has been, in order, to go back and forward through as a web
// browser does its pages: the files viewed, and the places jumped from in them.
//
// A place is { selection, scroll }, as OpenFile gives it.
export class Trail {

    // Each is { file, place }. The place is null until the user leaves it.
    #steps = [];

    #index = -1;

    get canGoBack() {
        return this.#index > 0;
    }

    get canGoForward() {
        return this.#index < this.#steps.length - 1;
    }

    // Notes that the user chose `file`, which takes the place of any steps that
    // they had gone back from. Choosing the file being viewed is a step only if it
    // `jumps` to somewhere else in it.
    visit(file, jumps = false) {
        if (file === this.#steps[this.#index]?.file && !jumps) return;

        this.#steps.splice(++this.#index, Infinity, { file, place: null });
    }

    // Notes where the user is in the file being viewed, before they go elsewhere.
    leave(place) {
        if (this.#index >= 0) {
            this.#steps[this.#index].place = place;
        }
    }

    // The step before, or null if there is none.
    back() {
        return this.canGoBack ? this.#steps[--this.#index] : null;
    }

    forward() {
        return this.canGoForward ? this.#steps[++this.#index] : null;
    }

    // Keeps the places in a file at the same code, as its text changes.
    edited(file, from, to) {
        const steps = this.#steps.filter((step) => step.file === file && step.place);
        if (from === to || !steps.length) return;

        const change = difference(from, to);

        for (const step of steps) {
            step.place = movePlace(step.place, change);
        }
    }

    clear() {
        this.#steps = [];
        this.#index = -1;
    }
}

function movePlace({ selection, scroll }, { start, removed, inserted }) {
    const removedEnd = start + removed.length;
    const moved = selection.map((index) => {
        if (index <= start) return index;

        return index >= removedEnd ? index + inserted.length - removed.length : start;
    });

    // How far to scroll is no longer known if the code has moved.
    return { selection: moved, scroll: moved[0] === selection[0] ? scroll : null };
}
