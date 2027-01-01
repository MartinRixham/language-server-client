import { loadTemplate } from './lib/files.js';

import { mark } from './matches.js';

// The code that matches.
export class TextMatches {

    snippets;

    // How many searches there have been.
    #searches = 0;

    // Whether the last of them is still under way.
    #busy = false;

    // `snippets` is the SnippetList to show it in.
    constructor(snippets) {
        this.snippets = snippets;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/text-matches.html');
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

        if (result?.error) {
            this.snippets.showNote(result.error.message ?? String(result.error));
        }
        else if (!result?.files.length) {
            this.snippets.showNote('No matching code');
        }
        else {
            this.snippets.showFiles(withLengths(result.files, text.length), folder,
                ({ lines }) => mark(lines.join('\n'), text),
                result.more && 'There are more matches than are shown');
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
}

// Every match is as long as the text that was searched for.
function withLengths(files, length) {
    return files.map(({ name, snippets }) => ({
        name,
        snippets: snippets.map((snippet) => ({
            ...snippet,
            matches: snippet.matches.map((match) => ({ ...match, length })),
        })),
    }));
}
