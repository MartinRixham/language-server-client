// The files the user has viewed, in order, to go back and forward through as a
// web browser does its pages.
export class Trail {

    #files = [];

    #index = -1;

    get canGoBack() {
        return this.#index > 0;
    }

    get canGoForward() {
        return this.#index < this.#files.length - 1;
    }

    // Notes that the user chose `file`, which takes the place of any that they
    // had gone back from.
    visit(file) {
        if (file === this.#files[this.#index]) return;

        this.#files.splice(++this.#index, Infinity, file);
    }

    // The file before, or null if there is none.
    back() {
        return this.canGoBack ? this.#files[--this.#index] : null;
    }

    forward() {
        return this.canGoForward ? this.#files[++this.#index] : null;
    }

    clear() {
        this.#files = [];
        this.#index = -1;
    }
}
