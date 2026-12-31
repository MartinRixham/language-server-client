import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { loadHighlighter } from './grammar.js';
import { highlight, languageOf } from './highlight.js';
import { detectIndent, indentAt, indentLines, unindentLines } from './indent.js';

// Colouring a longer file at every key press would be slow.
const MAX_HIGHLIGHTED = 100_000;

// A file being edited. Its text is in a textarea, whose own characters are
// transparent, over a copy of them in colour. Each file has a textarea to
// itself, which keeps its undo history, selection and scroll position.
export class OpenFile {

    path;

    name;

    modified = false;

    shown = false;

    #text;

    #savedText;

    #etag;

    // A textarea's lines end in \n alone, so these are put back on saving.
    #lineEnd;

    #indent;

    // From text to HTML: by patterns, until any grammar has loaded.
    #highlight;

    #onModified;

    #onEdited;

    #saving = Promise.resolve();

    #source = null;

    #wantsFocus = false;

    // `contents` are as readFile gives them. onModified(file) is called when
    // `modified` changes, and onEdited() whenever the user changes the text.
    constructor(path, name, { text, etag }, onModified, onEdited) {
        this.path = path;
        this.name = name;
        this.#lineEnd = text.includes('\r\n') ? '\r\n' : '\n';
        this.#text = this.#savedText = text.replace(/\r\n?/g, '\n');
        this.#etag = etag;
        this.#indent = detectIndent(this.#text);
        const language = languageOf(name);
        this.#highlight = (source) => highlight(source, language);
        this.#onModified = onModified;
        this.#onEdited = onEdited;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/open-file.html');
    }

    focus() {
        this.#wantsFocus = !this.#source;
        this.#source?.focus();
    }

    // Saves the file, after any save under way. False if it was not, as
    // something else has changed it on disk; `overwrite` saves it anyway.
    save(overwrite = false) {
        const saved = this.#saving.then(() => this.#write(overwrite));
        this.#saving = saved.catch(() => { });
        return saved;
    }

    async #write(overwrite) {
        const text = this.#text;
        const { etag, conflict } = await app.api.call('writeFile', this.path,
            text.replaceAll('\n', this.#lineEnd), overwrite ? null : this.#etag);
        if (conflict) return false;

        this.#etag = etag;
        this.#savedText = text;
        this.#updateModified();
        return true;
    }

    #updateModified() {
        const modified = this.#text !== this.#savedText;
        if (modified !== this.modified) {
            this.modified = modified;
            this.#onModified(this);
        }
    }

    page = new Binding({
        visible() { return this.shown; },
    });

    source = new Binding({
        init(element) {
            this.#source = element;
            element.value = this.#text;
            element.setAttribute('aria-label', this.name);
            element.setSelectionRange(0, 0);
            this.#render();
            this.#loadGrammar();
            if (this.#wantsFocus) this.focus();
        },
        events: {
            input(_, element) {
                this.#text = element.value;
                this.#render();
                this.#updateModified();
                this.#onEdited();
            },
            scroll(_, element) {
                const page = element.closest('.page');
                page.style.setProperty('--scroll-x', `${-element.scrollLeft}px`);
                page.style.setProperty('--scroll-y', `${-element.scrollTop}px`);
            },
            keydown(event, element) { this.#keyDown(event, element); },
        },
    });

    async #loadGrammar() {
        const highlighter = await loadHighlighter(this.name);
        if (highlighter) {
            this.#highlight = highlighter;
            this.#render();
        }
    }

    #render() {
        const page = this.#source.closest('.page');
        const long = this.#text.length > MAX_HIGHLIGHTED;
        page.classList.toggle('plain', long);
        page.querySelector('.colours').innerHTML = long ? '' : this.#highlight(this.#text);

        const numbers = page.querySelector('.line-numbers');
        const count = this.#text.split('\n').length;
        if (Number(numbers.dataset.count) !== count) {
            numbers.dataset.count = count;
            numbers.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
        }
    }

    #keyDown(event, element) {
        if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;

        const { value, selectionStart: start, selectionEnd: end } = element;

        if (event.key === 'Enter') {
            event.preventDefault();
            insert(`\n${indentAt(value, start)}`);
        }
        else if (event.key === 'Tab') {
            event.preventDefault();
            if (event.shiftKey || value.slice(start, end).includes('\n')) {
                this.#shiftLines(element, event.shiftKey ? unindentLines : indentLines);
            }
            else {
                insert(this.#indent);
            }
        }
    }

    // Replaces the selected lines with what `change` makes of them.
    #shiftLines(element, change) {
        const { value, selectionStart: start, selectionEnd: end } = element;
        const from = value.lastIndexOf('\n', start - 1) + 1;
        // A selection that ends at the start of a line leaves that line out.
        const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
        const next = value.indexOf('\n', last);
        const to = next < 0 ? value.length : next;

        const lines = value.slice(from, to);
        const changed = change(lines, this.#indent);
        if (changed === lines) return;

        element.setSelectionRange(from, to);
        insert(changed);

        if (start === end) {
            const caret = Math.max(from, start + changed.length - lines.length);
            element.setSelectionRange(caret, caret);
        }
        else {
            element.setSelectionRange(from, from + changed.length);
        }
    }
}

// Types over the focused textarea's selection. Unlike setting its value, this
// can be undone.
function insert(text) {
    document.execCommand(text ? 'insertText' : 'delete', false, text);
}
