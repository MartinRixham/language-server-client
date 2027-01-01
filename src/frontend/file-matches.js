import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { escape } from './highlight.js';
import { loadIcon } from './icons.js';
import { closeOnEscape, mark, note, split } from './matches.js';

// More than this is no use to read.
const MAX_FILES = 200;

// The paths of files whose names have the text in them, those that start with
// it first. Text with a slash in it is looked for in the whole path.
export function matchNames(paths, text) {
    const wanted = text.toLowerCase();
    const subject = (path) => (text.includes('/') ? path : split(path).name).toLowerCase();
    const found = paths.filter((path) => subject(path).includes(wanted));
    const starts = (path) => subject(path).startsWith(wanted);

    return [...found.filter(starts), ...found.filter((path) => !starts(path))];
}

// The files whose names match.
export class FileMatches {

    html = '';

    #onOpen;

    #onClose;

    #folder = null;

    #text = '';

    // Every file in the folder; null until they are read.
    #paths = null;

    // How many times they were asked for.
    #reads = 0;

    #found = [];

    #icon = '';

    // onOpen(path, name) opens a file.
    constructor(onOpen, onClose) {
        this.#onOpen = onOpen;
        this.#onClose = onClose;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/file-matches.html');
    }

    // Looks again at which files there are.
    async read(folder) {
        if (folder !== this.#folder) {
            this.#folder = folder;
            this.#paths = null;
            this.html = '';
        }

        const read = ++this.#reads;
        let paths = [];
        try {
            [paths, this.#icon] = await Promise.all([
                app.api.call('listFiles', folder),
                loadIcon('mimetypes/text-x-generic-symbolic.svg'),
            ]);
        }
        catch (error) {
            // The search of the text, which would fail alike, tells the user.
            console.warn(`listing files: ${error?.message ?? error}`);
        }

        if (read !== this.#reads) return;

        this.#paths = paths;
        this.find(this.#text);
    }

    find(text) {
        this.#text = text;

        if (!text || !this.#paths) return;

        const found = matchNames(this.#paths, text);
        this.#found = found.slice(0, MAX_FILES);

        const more = found.length > MAX_FILES ? note(`${found.length - MAX_FILES} more files match`) : '';
        this.html = this.#found.map((path, i) => this.#row(path, i)).join('') + more || note('No matching files');
    }

    #row(path, index) {
        const { directory, name } = split(path);
        const label = this.#text.includes('/') ? escape(name) : mark(name, this.#text);

        return `<button class="file-match" data-index="${index}" title="${escape(path).replaceAll('"', '&quot;')}">`
            + `<span class="icon">${this.#icon}</span><span class="name">${label}</span>`
            + `<span class="directory">${escape(directory)}</span></button>`;
    }

    list = new Binding({
        update(element) {
            element.innerHTML = this.html;
            element.scrollTop = 0;
        },
        events: {
            click({ target }) {
                const button = target.closest('.file-match');

                if (button) {
                    const path = this.#found[button.dataset.index];
                    this.#onOpen(`${this.#folder}/${path}`, split(path).name);
                }
            },
            keydown(event) { closeOnEscape(event, this.#onClose); },
        },
    });
}
