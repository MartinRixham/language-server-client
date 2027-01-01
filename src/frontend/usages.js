import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { escape } from './highlight.js';

// A snippet's lines as HTML, with each of its matches in a <mark>.
export function markMatches({ line, lines, matches }) {
    return lines.map((text, i) => {
        let html = '';
        let end = 0;

        for (const { shownAt, length } of matches.filter((match) => match.line === line + i)) {
            const start = Math.max(end, shownAt);
            html += escape(text.slice(end, start));
            end = Math.max(start, shownAt + length);
            html += `<mark>${escape(text.slice(start, end))}</mark>`;
        }

        return html + escape(text.slice(end));
    }).join('\n');
}

// Where a symbol in the code is used, or defined if that is in many places. It
// takes the editor's place until the user chooses one, or closes it.
export class Usages {

    title = '';

    snippets;

    // How many times they were asked for.
    #finds = 0;

    // `snippets` is the SnippetList to show them in.
    constructor(snippets) {
        this.snippets = snippets;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/usages.html');
    }

    // Lists what `find` resolves to, as findUsages gives it.
    async find(symbol, folder, find) {
        const current = ++this.#finds;
        this.title = `Usages of ${symbol}`;
        // A server can take a while, if it has only just started.
        this.snippets.showNote('Finding usages…');

        let result;
        try {
            result = await find();
        }
        catch (error) {
            result = { error };
        }

        if (current !== this.#finds) return;

        if (result.error) {
            this.snippets.showNote(result.error.message ?? String(result.error));
        }
        else if (!result.files.length) {
            this.snippets.showNote('No usages found');
        }
        else {
            this.snippets.showFiles(result.files, folder, markMatches,
                result.more && 'There are more usages than are shown');
        }
    }

    // Lists files that were found already, as findUsages gives them.
    show(title, { files }, folder) {
        this.#finds++;
        this.title = title;
        this.snippets.showFiles(files, folder, markMatches);
    }

    focus() {
        this.snippets.focus();
    }

    heading = new Binding({
        text() { return this.title; },
    });
}
