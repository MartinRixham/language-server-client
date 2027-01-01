import { loadTemplate } from './lib/files.js';

import { FileMatches } from './file-matches.js';
import { SnippetList } from './snippet-list.js';
import { TextMatches } from './text-matches.js';

// Searches the workspace's folder. What it finds takes the workspace's place in
// the window for as long as there is text to search for.
export class Search {

    fileMatches = new FileMatches((path, name) => this.#choose(path, name), () => this.close());

    textMatches = new TextMatches(
        new SnippetList((path, name, place) => this.#choose(path, name, place), () => this.close()));

    // The workspace's own, so that the side bar is as wide, and the user sees
    // what it reports.
    sidebarEdge;

    toasts;

    #window;

    #workspace;

    #header;

    #open = false;

    #text = '';

    // `window` is what has the workspace as its content.
    constructor(window, workspace, header) {
        this.#window = window;
        this.#workspace = workspace;
        this.#header = header;
        this.sidebarEdge = workspace.sidebarEdge;
        this.toasts = workspace.toasts;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/search.html');
    }

    get isOpen() {
        return this.#open;
    }

    // Shows the search bar, with what was last searched for, or goes back to it.
    async open() {
        if (this.#workspace.fileTree.path === null) return;

        this.#header.openSearch();
        if (this.#open) return;

        this.#open = true;

        // Or it would not find what was typed last.
        await this.#workspace.flush();

        // It may have been closed meanwhile.
        if (this.#open) {
            this.fileMatches.read(this.#workspace.fileTree.path);
            await this.search(this.#text);
        }
    }

    async search(text) {
        this.#text = text;

        if (!text) {
            this.textMatches.cancel();
            this.#show(this.#workspace);
            return;
        }

        this.fileMatches.find(text);

        if (await this.textMatches.find(this.#workspace.fileTree.path, text)) {
            this.#show(this);
        }
    }

    close() {
        if (!this.#open) return;

        this.#open = false;
        this.textMatches.cancel();
        this.#show(this.#workspace);
        this.#header.closeSearch();
        this.#workspace.focus();
    }

    #show(content) {
        if (this.#window.content !== content) {
            this.#window.content = content;
        }
    }

    // Stays open if the file cannot be.
    async #choose(path, name, place) {
        if (await this.#workspace.open(path, name, place)) {
            this.close();
        }
    }
}
