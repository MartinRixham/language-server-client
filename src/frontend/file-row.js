import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { showStatus } from './git-status.js';
import { loadIcon } from './icons.js';

export class FileRow {

    name;

    path;

    depth;

    selected = false;

    // Whether Tab stops at this row, as it does at only one in the tree.
    tabStop = false;

    modified = false;

    // Whether the tree's filter leaves it out.
    hidden = false;

    // In Git; null if it has not changed.
    status = null;

    // The severity of the worst problem in it; null if there is none.
    problem = null;

    #onActivate;

    #element;

    // Whether to scroll to the row once it is on the page.
    #wantsReveal = false;

    constructor({ name, path }, depth, onActivate) {
        this.name = name;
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

    // Whether the row is drawn by this element.
    isAt(element) {
        return this.#element === element;
    }

    // As a click on it.
    activate() {
        this.#onActivate();
    }

    // Scrolls the tree, if need be, to show the row.
    reveal() {
        this.#wantsReveal = !this.#element?.isConnected;
        this.#element?.scrollIntoView({ block: 'nearest' });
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
            element.querySelector('.name').textContent = this.name;

            // By then the rows loaded with it have their height, and the tree
            // has scrolled to where it was.
            if (this.#wantsReveal) {
                requestAnimationFrame(() => this.reveal());
            }
        },
        update(element) {
            element.hidden = this.hidden;
            element.classList.toggle('modified', this.modified);
            showStatus(element, this.name, this.status, this.problem);
            element.setAttribute('tabindex', this.tabStop ? 0 : -1);
            element.setAttribute('aria-selected', String(this.selected));
        },
        click() { this.activate(); },
    });
}
