import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

// The middle of the header bar: the title, or the search bar in its place.
export class HeaderTitle {

    heading;

    searching = false;

    #onSearch;

    #onClose;

    #entry = null;

    constructor(heading, onSearch, onClose) {
        this.heading = heading;
        this.#onSearch = onSearch;
        this.#onClose = onClose;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/header-title.html');
    }

    // What was last searched for is still there, selected for typing over.
    openSearch() {
        this.searching = true;
        this.#entry?.focus();
        this.#entry?.select();
    }

    closeSearch() {
        this.searching = false;
    }

    name = new Binding({
        text() { return this.heading; },
        visible() { return !this.searching; },
    });

    entry = new Binding({
        init(element) { this.#entry = element; },
        visible() { return this.searching; },
        events: {
            input(_, element) { this.#onSearch(element.value); },
            // The user has gone elsewhere, though not to another window.
            blur(_, element) {
                if (!element.value && document.hasFocus()) {
                    this.#onClose();
                }
            },
            keydown(event) {
                // An input method has its own use for it.
                if (event.key === 'Escape' && !event.isComposing) {
                    event.preventDefault();
                    this.#onClose();
                }
            },
        },
    });
}
