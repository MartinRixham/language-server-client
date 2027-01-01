import { FileMatches } from './file-matches.js';
import { SnippetList } from './snippet-list.js';
import { TextMatches } from './text-matches.js';

// Searches a folder. What it finds takes the place of whatever is in the layout for
// as long as there is text to search for.
export class Search {

    fileMatches = new FileMatches((path, name) => this.#choose(path, name), () => this.close());

    textMatches = new TextMatches(
        new SnippetList((path, name, place) => this.#choose(path, name, place), () => this.close()));

    #header;

    #layout;

    #onOpen;

    #onChoose;

    #onHide;

    #folder = null;

    #open = false;

    #text = '';

    // onOpen() is waited for before anything is searched. onChoose(path, name, place)
    // resolves to whether it opened the file that was chosen. onHide() puts something
    // else in the layout, when there is no text or the search is closed.
    constructor(header, layout, onOpen, onChoose, onHide) {
        this.#header = header;
        this.#layout = layout;
        this.#onOpen = onOpen;
        this.#onChoose = onChoose;
        this.#onHide = onHide;
    }

    get isOpen() {
        return this.#open;
    }

    // Shows the search bar, with what was last searched for, or goes back to it. Does
    // nothing if `folder` is null, as when none is open.
    async open(folder) {
        if (folder === null) return;

        this.#header.openSearch();
        if (this.#open) return;

        this.#open = true;
        this.#folder = folder;

        // Or it would not find what was typed last.
        await this.#onOpen();

        // It may have been closed meanwhile.
        if (this.#open) {
            this.fileMatches.read(folder);
            await this.search(this.#text);
        }
    }

    async search(text) {
        this.#text = text;

        if (!text) {
            this.textMatches.cancel();
            this.#onHide();
            return;
        }

        this.fileMatches.find(text);

        if (await this.textMatches.find(this.#folder, text)) {
            this.#showMatches();
        }
    }

    close() {
        if (!this.#open) return;

        this.#open = false;
        this.textMatches.cancel();
        this.#onHide();
        this.#header.closeSearch();
        this.#layout.main.focus();
    }

    // Leaves alone what is there already, as it would be made anew.
    #showMatches() {
        if (this.#layout.sidebar !== this.fileMatches) {
            this.#layout.sidebar = this.fileMatches;
        }

        if (this.#layout.main !== this.textMatches) {
            this.#layout.main = this.textMatches;
        }
    }

    // Stays open if the file cannot be.
    async #choose(path, name, place) {
        if (await this.#onChoose(path, name, place)) {
            this.close();
        }
    }
}
