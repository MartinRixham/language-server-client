import { FileMatches } from './file-matches.js';
import { SnippetList } from './snippet-list.js';
import { TextMatches } from './text-matches.js';

// Searches the workspace's folder. What it finds takes the place of the file tree
// and the editor for as long as there is text to search for.
export class Search {

    fileMatches = new FileMatches((path, name) => this.#choose(path, name), () => this.close());

    textMatches = new TextMatches(
        new SnippetList((path, name, place) => this.#choose(path, name, place), () => this.close()));

    #workspace;

    #header;

    #open = false;

    #text = '';

    constructor(workspace, header) {
        this.#workspace = workspace;
        this.#header = header;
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
            this.#showWorkspace();
            return;
        }

        this.fileMatches.find(text);

        if (await this.textMatches.find(this.#workspace.fileTree.path, text)) {
            this.#show(this.fileMatches, this.textMatches);
        }
    }

    close() {
        if (!this.#open) return;

        this.#open = false;
        this.textMatches.cancel();
        this.#showWorkspace();
        this.#header.closeSearch();
        this.#workspace.focus();
    }

    #showWorkspace() {
        this.#show(this.#workspace.fileTree, this.#workspace.editor);
    }

    // Leaves alone what is there already, as it would be made anew.
    #show(sidebar, main) {
        const { layout } = this.#workspace;

        if (layout.sidebar !== sidebar) {
            layout.sidebar = sidebar;
        }

        if (layout.main !== main) {
            layout.main = main;
        }
    }

    // Stays open if the file cannot be.
    async #choose(path, name, place) {
        if (await this.#workspace.open(path, name, place)) {
            this.close();
        }
    }
}
