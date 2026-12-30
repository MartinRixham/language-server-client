import { Binding } from './lib/datum/Datum.js';
import { loadIcon, loadTemplate } from './lib/files.js';

// A file or directory in the FileTree.
export class TreeRow {

    name;

    path;

    directory;

    depth;

    expanded = false;

    selected = false;

    modified = false;

    tabStop = false;

    #onActivate;

    #element;

    constructor({ name, path, directory }, depth, onActivate) {
        this.name = name;
        this.path = path;
        this.directory = directory;
        this.depth = depth;
        this.#onActivate = onActivate;
    }

    focus() {
        this.#element?.focus();
    }

    row = new Binding({
        async init(element) {
            this.#element = element;
            element.title = this.name;
            element.style.setProperty('--depth', this.depth);
            element.setAttribute('aria-level', this.depth + 1);

            const [template, icon, arrow] = await Promise.all([
                loadTemplate('html/tree-row.html'),
                loadIcon(this.directory ? 'places/folder-symbolic.svg' : 'mimetypes/text-x-generic-symbolic.svg'),
                this.directory ? loadIcon('ui/pan-end-symbolic.svg') : '',
            ]);
            element.innerHTML = template;
            element.querySelector('.arrow').innerHTML = arrow;
            element.querySelector('.icon').innerHTML = icon;
            element.querySelector('.name').textContent = this.name;
        },
        update(element) {
            const { expanded, selected, modified, tabStop } = this;
            element.tabIndex = tabStop ? 0 : -1;
            element.classList.toggle('expanded', expanded);
            element.classList.toggle('modified', modified);
            element.setAttribute('aria-selected', String(selected));
            if (this.directory) element.setAttribute('aria-expanded', String(expanded));
        },
        click() { this.#onActivate(); },
    });
}
