import { Binding } from './lib/datum/Datum.js';
import { loadIcon, loadTemplate } from './lib/files.js';

import { showStatus } from './git-status.js';

export class FileRow {

    path;

    depth;

    selected = false;

    modified = false;

    // In Git; null if it has not changed.
    status = null;

    #name;

    #onActivate;

    #element;

    constructor({ name, path }, depth, onActivate) {
        this.#name = name;
        this.path = path;
        this.depth = depth;
        this.#onActivate = onActivate;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/file-row.html');
    }

    focus() {
        this.#element?.focus();
    }

    row = new Binding({
        async init(element) {
            this.#element = element;
            element.style.setProperty('--depth', this.depth);
            element.setAttribute('aria-level', this.depth + 1);

            const [template, icon] = await Promise.all([
                loadTemplate('html/tree-row.html'),
                loadIcon('mimetypes/text-x-generic-symbolic.svg'),
            ]);

            element.innerHTML = template;
            element.querySelector('.icon').innerHTML = icon;
            element.querySelector('.name').textContent = this.#name;
        },
        update(element) {
            element.classList.toggle('modified', this.modified);
            showStatus(element, this.#name, this.status);
            element.setAttribute('aria-selected', String(this.selected));
        },
        click() { this.#onActivate(); },
    });
}
