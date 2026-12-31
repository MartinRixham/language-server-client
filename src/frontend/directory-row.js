import { Binding } from './lib/datum/Datum.js';
import { loadIcon, loadTemplate } from './lib/files.js';

import { showStatus } from './git-status.js';

// A directory in the file tree, with the rows for what is in it. `children` is
// empty while it is closed.
export class DirectoryRow {

    name;

    path;

    depth;

    children = [];

    expanded = false;

    selected = false;

    modified = false;

    // In Git; null if it has not changed.
    status = null;

    #load;

    // Settles once the directory has been read since it was last opened.
    #filled = Promise.resolve();

    #element;

    // load(path, depth, add) calls add(rows) with a directory's rows, and
    // resolves to whether it could.
    constructor({ name, path }, depth, load) {
        this.name = name;
        this.path = path;
        this.depth = depth;
        this.#load = load;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/directory-row.html');
    }

    focus() {
        this.#element?.focus();
    }

    row = new Binding({
        async init(element) {
            this.#element = element;
            element.style.setProperty('--depth', this.depth);
            element.setAttribute('aria-level', this.depth + 1);

            const [template, icon, arrow] = await Promise.all([
                loadTemplate('html/tree-row.html'),
                loadIcon('places/folder-symbolic.svg'),
                loadIcon('ui/pan-end-symbolic.svg'),
            ]);

            element.innerHTML = template;
            element.querySelector('.arrow').innerHTML = arrow;
            element.querySelector('.icon').innerHTML = icon;
            element.querySelector('.name').textContent = this.name;
        },
        update(element) {
            element.classList.toggle('expanded', this.expanded);
            element.classList.toggle('modified', this.modified);
            showStatus(element, this.name, this.status);
            element.setAttribute('aria-selected', String(this.selected));
            element.setAttribute('aria-expanded', String(this.expanded));
        },
        click() { this.#toggle(); },
    });

    #toggle() {
        if (this.expanded) {
            this.#collapse();
        }
        else {
            this.expand();
        }
    }

    // Opens the directory, if it is closed, and resolves once it has its rows.
    expand() {
        if (!this.expanded) {
            this.expanded = true;
            this.#filled = this.#fill();
        }

        return this.#filled;
    }

    async #fill() {
        const loaded = await this.#load(this.path, this.depth + 1, (rows) => {
            // It may have been closed while it loaded, or closed and opened
            // again, and so filled already.
            if (this.expanded && !this.children.length) {
                this.children.push(...rows);
            }
        });

        if (!loaded) {
            this.expanded = false;
        }
    }

    #collapse() {
        this.expanded = false;
        this.children.splice(0, this.children.length);
    }
}
