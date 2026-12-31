import { Binding } from './lib/datum/Datum.js';

import { escape, highlight, languageOf } from './highlight.js';
import { closeOnEscape, mark, note, split } from './matches.js';

// The code that matches.
export class TextMatches {

    html = '';

    #onOpen;

    #onClose;

    // How many searches there have been.
    #searches = 0;

    // Whether the last of them is still under way.
    #busy = false;

    // The { path, name, snippet, length } of each button.
    #found = [];

    // onOpen(path, name, { line, column, length }) opens a file at a match.
    constructor(onOpen, onClose) {
        this.#onOpen = onOpen;
        this.#onClose = onClose;
    }

    // Whether it finished, and was not cancelled. Until then what was found
    // before stays.
    async find(folder, text) {
        const search = ++this.#searches;
        this.#busy = true;

        let result;
        try {
            result = await app.api.call('searchText', folder, text);
        }
        catch (error) {
            result = { error };
        }

        if (search !== this.#searches) return false;

        this.#busy = false;
        this.#found = [];

        if (result?.error) {
            this.html = note(result.error.message ?? String(result.error));
        }
        else if (!result?.files.length) {
            this.html = note('No matching code');
        }
        else {
            const more = result.more ? note('There are more matches than are shown') : '';
            this.html = result.files.map((file) => this.#section(file, folder, text)).join('') + more;
        }

        return true;
    }

    cancel() {
        this.#searches++;

        if (this.#busy) {
            this.#busy = false;
            app.api.call('stopSearch');
        }
    }

    #section({ name: path, snippets }, folder, text) {
        const { directory, name } = split(path);
        const buttons = snippets.map((snippet) => {
            this.#found.push({ path: `${folder}/${path}`, name, snippet, length: text.length });

            return this.#button(snippet, name, text, this.#found.length - 1);
        });

        return `<h2>${escape(name)} <span class="directory">${escape(directory)}</span></h2>${buttons.join('')}`;
    }

    #button({ line, lines }, name, text, index) {
        const source = lines.join('\n');
        const numbers = lines.map((_, i) => line + i).join('\n');

        return `<button class="snippet" data-index="${index}"><span class="numbers">${numbers}</span>`
            + `<span class="lines"><span class="marks" aria-hidden="true">${mark(source, text)}</span>`
            + `<span class="colours">${highlight(source, languageOf(name))}</span></span></button>`;
    }

    // Opens the snippet at the line that was clicked, or at its first match if
    // it was not with the pointer.
    #choose(button, event) {
        const { path, name, snippet, length } = this.#found[button.dataset.index];
        let place = snippet.matches[0];

        if (event.detail) {
            const { top, height } = button.querySelector('.lines').getBoundingClientRect();
            const row = Math.floor((event.clientY - top) / height * snippet.lines.length);
            const line = snippet.line + Math.min(Math.max(row, 0), snippet.lines.length - 1);
            place = snippet.matches.find((match) => match.line === line) ?? { line, column: 0, length: 0 };
        }

        this.#onOpen(path, name, { length, ...place });
    }

    list = new Binding({
        update(element) {
            element.innerHTML = this.html;
            element.scrollTop = 0;
        },
        events: {
            click(event) {
                const button = event.target.closest('.snippet');

                if (button) {
                    this.#choose(button, event);
                }
            },
            keydown(event) { closeOnEscape(event, this.#onClose); },
        },
    });
}
