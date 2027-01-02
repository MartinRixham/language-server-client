import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';
import { Menu } from './lib/menu.js';
import { openContextMenu } from './lib/context-menu.js';

import { loadHighlighter } from './grammar.js';
import { highlight, languageOf, nameByText } from './highlight.js';
import { History } from './history.js';
import { detectIndent, indentAt, indentLines, unindentLines } from './indent.js';
import { LineStatus, normalise, statusHtml } from './line-status.js';
import { moveProblems, placeProblems, problemsHtml } from './problems.js';
import { namesIn, symbolAt } from './symbol.js';
import { contains, Tip } from './tip.js';
import { linesInView, linesToDraw } from './visible-lines.js';

// Colouring a longer file at every key press would be slow.
const MAX_HIGHLIGHTED = 100_000;

// Looking for what is under the pointer in more than this would be slow too, as in a
// file that is all on one line.
const MAX_MEASURED = 20_000;

// A file being edited. Its text is in a textarea, whose own characters are
// transparent, over a copy of them in colour. Each file has a textarea to
// itself, which keeps its selection and scroll position.
export class OpenFile {

    path;

    name;

    modified = false;

    shown = false;

    // Whether a language server can find where what is in it is used.
    canFindUsages = false;

    // Whether it can find where that is defined.
    canFindDefinitions = false;

    // Whether it can find the type of that.
    canFindTypes = false;

    // Without the newline that ends the last line, which would look like another
    // line. As in Vim, saving puts it back, or adds it if there was none.
    #text;

    #savedText;

    #etag;

    // A textarea's lines end in \n alone, so these are put back on saving.
    #lineEnd;

    #indent;

    // From text, and where to start and end in it, to HTML: by patterns, until
    // any grammar has loaded.
    #highlight;

    // The text's lines.
    #lines = [];

    // Which of them are drawn, in colour and with their problems, as [first, end].
    #drawn = [0, 0];

    // Notices when the page is shown, or has room for more lines.
    #resizes = new ResizeObserver(() => {
        this.#tip.hide();
        this.#restoreScroll();
        this.#drawNewLines();
    });

    #onModified;

    #onEdited;

    #onMoved;

    #onFindUsages;

    #onGoToDefinition;

    #tip;

    #saving = Promise.resolve();

    #source = null;

    #history = new History();

    // The selection before the change being made.
    #selection = [0, 0];

    // Whether an input method is still composing what the user types.
    #composing = false;

    // Whether #edit is making a change, which it notes as a whole.
    #editing = false;

    #wantsFocus = false;

    // The place to go to once it is on the page, if not where it was before.
    #wantsPlace = null;

    // How far the textarea has scrolled, as [left, top]. It is a new one each time
    // the file is put back on the page.
    #scroll = [0, 0];

    // Where to scroll to once it is shown, or null if it is there.
    #wantsScroll = null;

    #hasGrammar = false;

    // What Git has to say of the lines; null if nothing.
    #lineStatus = null;

    // The HTML that shows it.
    #statusHtml = '';

    // What a language server finds wrong, as placeProblems gives it.
    #problems = [];

    // How many times it was asked for.
    #statusReads = 0;

    // `contents` are as readFile gives them. onModified(file) is called when
    // `modified` changes, onEdited() whenever the user changes the text, and
    // onMoved(from, to) whenever anything does, with the text before and after.
    // onFindUsages(symbol, line, column) and onGoToDefinition, with the same, are
    // called when the user asks where the symbol at that place, counted from 0, is
    // used or defined. findType(line, column) gives a promise of the type of what is
    // there, as code, or of null.
    constructor(path, name, { text, etag },
        { onModified, onEdited, onMoved, onFindUsages, onGoToDefinition, findType }) {
        this.path = path;
        this.name = name;
        this.#setSaved(text);
        this.#text = this.#savedText;
        this.#etag = etag;
        this.#indent = detectIndent(this.#text);
        const language = languageOf(nameByText(name, this.#text));
        this.#highlight = (source, from, to) => highlight(source, language, from, to);
        this.#onModified = onModified;
        this.#onEdited = onEdited;
        this.#onMoved = onMoved;
        this.#onFindUsages = onFindUsages;
        this.#onGoToDefinition = onGoToDefinition;
        this.#tip = new Tip(
            (x, y) => this.#lookAt(x, y),
            ({ line, column }) => findType(line, column),
            (type) => highlight(type, language),
        );
    }

    // The text as saving would write it, but for how its lines end.
    get contents() {
        // An empty file has no lines to end.
        return this.#text && `${this.#text}\n`;
    }

    // Shows the problems that a language server found in `contents`, as they were
    // then.
    showProblems(problems, contents) {
        this.#tip.hide();
        const text = normalise(contents);
        this.#problems = moveProblems(placeProblems(problems, text), text, this.#text);

        if (this.#source) {
            this.#drawProblems();
        }
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/open-file.html');
    }

    focus() {
        this.#wantsFocus = !this.#source?.isConnected;
        this.#source?.focus();
    }

    // Selects this much of a line, counted from 1, and scrolls to it. The file
    // may no longer have it, in which case it is the nearest there is.
    goTo(line, column, length) {
        this.goToPlace({ selection: this.#rangeOf(line, column, length), scroll: null });
    }

    // Whether the selection is already within what goTo would select.
    isAt(line, column, length) {
        const [start, end] = this.#rangeOf(line, column, length);
        const { selection } = this.place;

        return selection[0] >= start && selection[1] <= end;
    }

    #rangeOf(line, column, length) {
        const lines = this.#text.split('\n').slice(0, line - 1);
        const start = Math.min(lengthOf(lines) + column, this.#text.length);

        return [start, Math.min(start + length, this.#text.length)];
    }

    // Where the user is in the file: the selection, as [start, end], and how far
    // it has scrolled, as [left, top], or null if the selection is to be centred.
    get place() {
        return this.#wantsPlace
            ?? { selection: this.#source ? selectionOf(this.#source) : [0, 0], scroll: this.#scroll };
    }

    // Goes back to a place, and focuses the file.
    goToPlace(place) {
        if (!this.#source?.isConnected) {
            this.#wantsPlace = place;
            this.#wantsFocus = true;
            return;
        }

        this.#source.setSelectionRange(...place.selection);
        this.#wantsScroll = place.scroll;

        if (place.scroll) {
            this.#source.focus({ preventScroll: true });
            this.#restoreScroll();
        }
        else {
            this.#focusSelection();
            this.#centreSelection();
        }
    }

    // Focusing it scrolls to the selection, but only if it was not focused.
    #focusSelection() {
        this.#source.blur();
        this.#source.focus();
    }

    // Focusing it alone would leave the selection at the very edge.
    #centreSelection() {
        const { selectionStart, clientHeight, scrollHeight } = this.#source;
        const line = this.#text.slice(0, selectionStart).split('\n').length;
        const middle = (line - 0.5) / this.#text.split('\n').length * scrollHeight;

        this.#source.scrollTop = Math.max(0, middle - clientHeight / 2);
    }

    undo() {
        this.#apply(() => this.#history.undo());
    }

    redo() {
        this.#apply(() => this.#history.redo());
    }

    // Makes the change that `take` takes from the history, if any.
    #apply(take) {
        const element = this.#source;
        if (!element || this.#composing) return;

        const change = take();
        if (!change) return;

        element.setRangeText(change.text, change.start, change.end);
        element.setSelectionRange(...change.selection);
        this.#focusSelection();
        this.#textChanged(element);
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
        const { contents } = this;
        const { etag, conflict } = await app.api.call('writeFile', this.path,
            contents.replaceAll('\n', this.#lineEnd), overwrite ? null : this.#etag);
        if (conflict) return false;

        this.#etag = etag;
        this.#savedText = text;
        this.#updateModified();
        return true;
    }

    // Takes up what is on disk, after any save under way, if something else has
    // changed it. The user can undo that, as any change. Changes that are not
    // saved are lost, unless `keepsChanges`, which then leaves the file as it is.
    reload(keepsChanges = false) {
        const loaded = this.#saving.then(() => this.#read(keepsChanges));
        this.#saving = loaded.catch(() => { });
        return loaded;
    }

    async #read(keepsChanges) {
        const { text, etag } = await app.api.call('readFile', this.path);
        // Saving would otherwise no longer find that it has changed on disk.
        if (etag === this.#etag || (keepsChanges && this.modified)) return;

        this.#etag = etag;
        this.#setSaved(text);

        const element = this.#source;

        if (element && element.value !== this.#savedText) {
            const { scrollTop, scrollLeft } = element;
            const [start, end] = selectionOf(element);

            this.#edit(element, () => {
                element.value = this.#savedText;
                element.setSelectionRange(start, end);
            });
            element.scrollTop = scrollTop;
            element.scrollLeft = scrollLeft;
        }
        else {
            this.#setText(this.#savedText);
            this.#updateModified();
        }
    }

    // Notes the text of the file on disk.
    #setSaved(text) {
        this.#lineEnd = text.includes('\r\n') ? '\r\n' : '\n';
        this.#savedText = normalise(text);
    }

    // Looks again at what is committed and staged, to show which lines differ.
    async refreshStatus() {
        const read = ++this.#statusReads;
        let versions;
        try {
            versions = await app.api.call('gitVersions', this.path);
        }
        catch (error) {
            // As in the file tree, this is not worth a toast.
            console.warn(`git versions: ${error?.message ?? error}`);
            return;
        }

        // It was asked for again meanwhile.
        if (read !== this.#statusReads) return;

        this.#lineStatus = versions && new LineStatus(versions);

        if (this.#source) {
            this.#renderStatus();
        }
    }

    // It can scroll only while it is shown.
    #restoreScroll() {
        if (!this.#wantsScroll || !this.shown || !this.#source.isConnected) return;

        [this.#source.scrollLeft, this.#source.scrollTop] = this.#wantsScroll;
        this.#wantsScroll = null;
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
            const { selection, scroll } = this.place;
            this.#wantsScroll = scroll;
            this.#wantsPlace = null;
            this.#source = element;
            this.#statusHtml = '';
            element.value = this.#text;
            element.setAttribute('aria-label', this.name);
            element.setSelectionRange(...selection);
            this.#render();
            this.#resizes.disconnect();
            this.#resizes.observe(element);

            if (!this.#hasGrammar) {
                this.#loadGrammar();
            }

            if (this.#wantsFocus) {
                this.#wantsFocus = false;
                // Or it would scroll to the selection, after the scroll below.
                element.focus({ preventScroll: !!this.#wantsScroll });
            }

            if (!scroll) {
                this.#centreSelection();
            }

            this.#restoreScroll();
        },
        events: {
            beforeinput(event, element) {
                // WebKit's own undo is not only for this file.
                if (event.inputType === 'historyUndo') {
                    event.preventDefault();
                    this.undo();
                }
                else if (event.inputType === 'historyRedo') {
                    event.preventDefault();
                    this.redo();
                }
                else if (!this.#editing) {
                    this.#selection = selectionOf(element);
                }
            },
            input(event, element) {
                if (!this.#editing) {
                    this.#record(element, this.#kindOf(event));
                }
            },
            compositionstart() {
                this.#composing = true;
                this.#history.endStep();
            },
            compositionend() { this.#composing = false; },
            scroll(_, element) {
                this.#tip.hide();

                if (this.shown) {
                    this.#scroll = [element.scrollLeft, element.scrollTop];
                }

                const page = element.closest('.page');
                page.style.setProperty('--scroll-x', `${-element.scrollLeft}px`);
                page.style.setProperty('--scroll-y', `${-element.scrollTop}px`);
                this.#drawNewLines();
            },
            keydown(event, element) {
                this.#tip.hide();
                this.#keyDown(event, element);
            },
            mousedown() { this.#tip.hide(); },
            mouseleave() { this.#tip.hide(); },
            contextmenu(event, element) { this.#openMenu(event, element); },
            // The text covers the underlines, so they get no events of their own.
            mousemove(event, element) {
                this.#tip.pointAt(event, element.closest('.page').querySelector('.tip'));
            },
        },
    });

    // What kind of change the user made, for the history to join it to others of
    // its kind, or null if it stands alone. Typing is undone a word at a time.
    #kindOf({ inputType, data }) {
        if (this.#composing || inputType === 'insertFromComposition') return 'composition';

        if (inputType === 'insertText' && data?.length === 1) {
            const [start] = this.#selection;

            if (/\S/.test(data) && /\s/.test(this.#text[start - 1] ?? '')) {
                this.#history.endStep();
            }

            return 'typing';
        }

        return ['deleteContentBackward', 'deleteContentForward'].includes(inputType) ? inputType : null;
    }

    // Has `change` change the text and selection, as one step to undo.
    #edit(element, change) {
        this.#selection = selectionOf(element);
        this.#editing = true;
        try {
            change();
        }
        finally {
            this.#editing = false;
        }
        this.#record(element);
    }

    #record(element, kind = null) {
        this.#history.record(this.#text, element.value, this.#selection, selectionOf(element), kind);
        this.#textChanged(element);
    }

    #setText(text) {
        this.#tip.hide();
        const before = this.#text;
        this.#problems = moveProblems(this.#problems, before, text);
        this.#text = text;
        this.#onMoved(before, text);
    }

    #textChanged(element) {
        this.#setText(element.value);
        this.#render();
        this.#updateModified();
        this.#onEdited();
    }

    async #loadGrammar() {
        const highlighter = await loadHighlighter(nameByText(this.name, this.#text));
        if (highlighter) {
            this.#hasGrammar = true;
            this.#highlight = highlighter;
            this.#drawLines();
        }
    }

    #render() {
        const page = this.#source.closest('.page');
        this.#lines = this.#text.split('\n');
        this.#drawLines();

        const numbers = page.querySelector('.line-numbers');
        const count = this.#lines.length;
        if (Number(numbers.dataset.count) !== count) {
            numbers.dataset.count = count;
            numbers.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
        }

        this.#renderStatus();
    }

    // Draws the lines in view, and some around them. The rest would take most of
    // the time, at every key press.
    #drawLines() {
        this.#drawn = linesToDraw(this.#linesInView(), this.#lines.length);
        this.#drawColours();
        this.#drawProblems();
    }

    #drawColours() {
        const page = this.#source.closest('.page');
        const colours = page.querySelector('.colours');
        const long = this.#text.length > MAX_HIGHLIGHTED;
        page.classList.toggle('plain', long);

        // Some grammars need the last line to end too. The copy looks the same.
        colours.innerHTML = long ? '' : this.#drawnHtml((from, to) => this.#highlight(`${this.#text}\n`, from, to));
    }

    // Underlines the problems.
    #drawProblems() {
        this.#source.closest('.page').querySelector('.problems').innerHTML = this.#problems.length
            ? this.#drawnHtml((from, to) => problemsHtml(`${this.#text}\n`, this.#problems, from, to))
            : '';
    }

    // What `draw` makes of the lines to draw, given where in the text they start
    // and end. Empty lines take the place of those before, to lay out as the
    // textarea does.
    #drawnHtml(draw) {
        const [first, end] = this.#drawn;
        const from = lengthOf(this.#lines.slice(0, first));
        const to = from + lengthOf(this.#lines.slice(first, end));

        return '\n'.repeat(first) + draw(from, to);
    }

    // What is at a point in the window, for the tip.
    #lookAt(x, y) {
        const { problems, area } = this.#problemsAt(x, y);
        const symbol = this.canFindTypes && !this.#composing ? this.#symbolUnder(x, y) : null;

        return { problems, symbol, areas: [area, symbol?.area].filter(Boolean) };
    }

    // What is wrong there, and the `area` of the code that it is wrong with, if any is.
    #problemsAt(x, y) {
        const marks = this.#source.closest('.page').querySelectorAll('.problems > [data-problems]');

        for (const mark of marks) {
            const area = [...mark.getClientRects()].find((rect) => contains(rect, x, y));

            if (area) {
                const problems = mark.dataset.problems.split(' ').map((index) => this.#problems[index]);

                return { problems, area };
            }
        }

        return { problems: [], area: null };
    }

    // The symbol at a point in the window, as symbolAt gives it, with the `area` that it
    // takes up there, or null if there is none. The textarea cannot say where its text
    // is, so this looks in a copy.
    #symbolUnder(x, y) {
        const [first, end] = this.#linesInView();
        const code = this.#lines.slice(first, end).join('\n');
        if (!code || code.length > MAX_MEASURED) return null;

        const copy = this.#source.closest('.page').querySelector('.measure');
        copy.textContent = '\n'.repeat(first) + code;
        const range = document.createRange();

        try {
            for (const { 0: { length }, index } of namesIn(code, this.name)) {
                range.setStart(copy.firstChild, first + index);
                range.setEnd(copy.firstChild, first + index + length);
                const area = range.getBoundingClientRect();

                if (contains(area, x, y)) {
                    const start = lengthOf(this.#lines.slice(0, first)) + index;
                    const symbol = symbolAt(this.#text, start, start, this.name);

                    return symbol && { ...symbol, area };
                }
            }
        }
        finally {
            copy.textContent = '';
        }

        return null;
    }

    // Draws again if any line now in view is not drawn.
    #drawNewLines() {
        const [first, end] = this.#linesInView();

        if (first < this.#drawn[0] || end > this.#drawn[1]) {
            this.#drawLines();
        }
    }

    #linesInView() {
        return linesInView(this.#source, this.#lines.length);
    }

    #renderStatus() {
        const html = this.#lineStatus ? statusHtml(this.#lineStatus.of(this.#text)) : '';

        if (html !== this.#statusHtml) {
            this.#statusHtml = html;
            this.#source.closest('.page').querySelector('.line-status').innerHTML = html;
        }
    }

    // Opens a menu for the symbol that was right-clicked, if there is something to
    // do with it. It has what WebKit's own has, as that cannot be added to from
    // here, and is left to open anywhere else.
    #openMenu(event, element) {
        // Right-clicking has moved the caret there, unless it was on the selection.
        const [start, end] = selectionOf(element);
        const canFind = this.canFindDefinitions || this.canFindUsages;
        const symbol = canFind && !this.#composing ? symbolAt(this.#text, start, end, this.name) : null;
        if (!symbol) return;

        event.preventDefault();

        const command = (label, name) => ({
            label,
            action: () => {
                element.focus({ preventScroll: true });
                // Letting go of the right button on the selection cleared it.
                element.setSelectionRange(start, end);
                document.execCommand(name);
            },
        });
        const { text, line, column } = symbol;
        const menu = new Menu([
            [
                ...(this.canFindDefinitions
                    ? [{ label: 'Go to Definition', action: () => this.#onGoToDefinition(text, line, column) }] : []),
                ...(this.canFindUsages
                    ? [{ label: 'Find Usages', action: () => this.#onFindUsages(text, line, column) }] : []),
            ],
            [
                ...(start === end ? [] : [command('Cut', 'cut'), command('Copy', 'copy')]),
                command('Paste', 'paste'),
                ...(start === end ? [] : [command('Delete', 'delete')]),
            ],
            [command('Select All', 'selectAll')],
        ]);
        openContextMenu(menu, event.clientX, event.clientY);
    }

    #keyDown(event, element) {
        if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;

        const { value, selectionStart: start, selectionEnd: end } = element;

        if (event.key === 'Enter') {
            event.preventDefault();
            this.#edit(element, () => insert(`\n${indentAt(value, start)}`));
        }
        else if (event.key === 'Tab') {
            event.preventDefault();
            if (event.shiftKey || value.slice(start, end).includes('\n')) {
                this.#shiftLines(element, event.shiftKey ? unindentLines : indentLines);
            }
            else {
                this.#edit(element, () => insert(this.#indent));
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

        this.#edit(element, () => {
            element.setSelectionRange(from, to);
            insert(changed);

            if (start === end) {
                const caret = Math.max(from, start + changed.length - lines.length);
                element.setSelectionRange(caret, caret);
            }
            else {
                element.setSelectionRange(from, from + changed.length);
            }
        });
    }
}

function selectionOf({ selectionStart, selectionEnd }) {
    return [selectionStart, selectionEnd];
}

// How much of the text the lines are, with the newline that ends each.
function lengthOf(lines) {
    return lines.reduce((length, line) => length + line.length + 1, 0);
}

// Types over the focused textarea's selection.
function insert(text) {
    document.execCommand(text ? 'insertText' : 'delete', false, text);
}
