import { loadTemplate } from './lib/files.js';

import { SidebarEdge } from './sidebar-edge.js';

// What is below the header bar: a side bar, and the main content beside it.
// Assigning to `sidebar` or `main` changes what is shown there.
export class Layout {

    sidebar;

    main;

    toasts;

    sidebarEdge = new SidebarEdge();

    constructor(sidebar, main, toasts) {
        this.sidebar = sidebar;
        this.main = main;
        this.toasts = toasts;
    }

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/layout.html');
    }

    // Makes the side bar as wide as it was last time.
    async restore() {
        await this.sidebarEdge.restore();
    }
}
