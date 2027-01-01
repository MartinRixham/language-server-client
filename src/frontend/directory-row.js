import { Binding } from './lib/datum/Datum.js';
import { loadTemplate } from './lib/files.js';

import { showStatus } from './git-status.js';
import { loadIcon } from './icons.js';

// A directory in the file tree, with the rows for what is in it. `children` is
// empty while it is closed. Directories with nothing but another in them share the
// row of the innermost, whose name is then as a/b/c.
export class DirectoryRow {

    name;

    path;

    // The path of the outermost directory that the row stands for.
    top;

    depth;

    children = [];

    expanded = false;

    // Whether `children` has been read, though there may be none.
    filled = false;

    selected = false;

    // Whether Tab stops at this row, as it does at only one in the tree.
    tabStop = false;

    modified = false;

    // Whether the tree's filter leaves it out.
    hidden = false;

    // In Git; null if it has not changed.
    status = null;

    // The severity of the worst problem in the files inside it; null if there is none.
    problem = null;

    #load;

    // Settles once the directory has been read since it was last opened.
    #filled = Promise.resolve();

    #element;

    // load(path, depth, add) calls add(rows) with a directory's rows, and
    // resolves to whether it could.
    constructor({ name, path, top = path }, depth, load) {
        this.name = name;
        this.path = path;
        this.top = top;
        this.depth = depth;
        this.#load = load;
    }

    async onBind(element) {
        // Datum leaves its methods on an array inside a row that it took off the
        // page, where they would go on changing the elements of before.
        this.children = [...this.children];
        element.innerHTML = await loadTemplate('html/directory-row.html');
    }

    focus() {
        this.#element?.focus();
    }

    // Whether the row is drawn by this element.
    isAt(element) {
        return this.#element === element;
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
            element.hidden = this.hidden;
            element.classList.toggle('expanded', this.expanded);
            element.classList.toggle('modified', this.modified);
            showStatus(element, this.name, this.status, this.problem);
            element.setAttribute('tabindex', this.tabStop ? 0 : -1);
            element.setAttribute('aria-selected', String(this.selected));
            element.setAttribute('aria-expanded', String(this.expanded));
        },
        click() { this.activate(); },
    });

    // Opens or closes the directory, as a click on it.
    activate() {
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
            if (this.expanded && !this.filled) {
                this.filled = true;
                this.children.push(...rows);
            }
        });

        if (!loaded) {
            this.expanded = false;
        }
    }

    #collapse() {
        this.expanded = false;
        this.filled = false;
        this.children.splice(0, this.children.length);
    }
}
