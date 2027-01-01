import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { escape, highlight, languageOf } from './highlight.js';
import { closeOnEscape, note, split } from './matches.js';

// Code from many files, a few lines at a time, that opens where it is clicked.
export class SnippetList {

    html = '';

    #onOpen;

    #onClose;

    #element = null;

    #wantsFocus = false;

    // The { path, name, snippet } of each button.
    #found = [];

    // onOpen(path, name, { line, column, length }) opens a file at a match, and
    // onClose() is called when the user closes this, with Escape.
    constructor(onOpen, onClose) {
        this.#onOpen = onOpen;
        this.#onClose = onClose;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/snippet-list.html');
    }

    // So that the keyboard scrolls it, and closes it. If it is not on the page yet,
    // it gets the focus once it is.
    focus() {
        this.#wantsFocus = !this.#element?.isConnected;
        this.#element?.focus();
    }

    // Shows only a line of text, with no code.
    showNote(text) {
        this.#found = [];
        this.html = note(text);
    }

    // Shows snippets, in files as searchText gives them, where every match has a
    // `length`. markOf(snippet) gives the HTML of its lines with the matches
    // marked.
    showFiles(files, folder, markOf, more) {
        this.#found = [];
        this.html = files.map((file) => this.#section(file, folder, markOf)).join('')
            + (more ? note(more) : '');
    }

    #section({ name: file, snippets }, folder, markOf) {
        const { directory, name } = split(file);
        // It is a whole path if it is outside the folder.
        const path = file.startsWith('/') ? file : `${folder}/${file}`;
        const buttons = snippets.map((snippet) => {
            this.#found.push({ path, name, snippet });

            return this.#button(snippet, name, markOf(snippet), this.#found.length - 1);
        });

        return `<h2>${escape(name)} <span class="directory">${escape(directory)}</span></h2>${buttons.join('')}`;
    }

    #button({ line, lines }, name, marks, index) {
        const numbers = lines.map((_, i) => line + i).join('\n');

        return `<button class="snippet" data-index="${index}"><span class="numbers">${numbers}</span>`
            + `<span class="lines"><span class="marks" aria-hidden="true">${marks}</span>`
            + `<span class="colours">${highlight(lines.join('\n'), languageOf(name))}</span></span></button>`;
    }

    // Opens the snippet at the line that was clicked, or at its first match if
    // it was not with the pointer.
    #choose(button, event) {
        const { path, name, snippet } = this.#found[button.dataset.index];
        let place = snippet.matches[0];

        if (event.detail) {
            const { top, height } = button.querySelector('.lines').getBoundingClientRect();
            const row = Math.floor((event.clientY - top) / height * snippet.lines.length);
            const line = snippet.line + Math.min(Math.max(row, 0), snippet.lines.length - 1);
            place = snippet.matches.find((match) => match.line === line) ?? { line, column: 0, length: 0 };
        }

        this.#onOpen(path, name, { line: place.line, column: place.column, length: place.length });
    }

    list = new Binding({
        init(element) {
            this.#element = element;

            if (this.#wantsFocus) {
                this.#wantsFocus = false;
                element.focus();
            }
        },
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
