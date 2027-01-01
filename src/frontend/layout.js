import { loadTemplate } from './lib/files.js';
import { ToastOverlay } from './lib/toast-overlay.js';

import { SidebarEdge } from './sidebar-edge.js';

// What is below the header bar: a side bar, the main content beside it, and the
// toasts over them. Assigning to `sidebar` or `main` changes what is shown there.
export class Layout {

    sidebar = null;

    main = null;

    toasts = new ToastOverlay();

    sidebarEdge = new SidebarEdge();

    async onBind(element) {
        element.innerHTML = await loadTemplate('html/layout.html');
    }

    // Makes the side bar as wide as it was last time.
    async restore() {
        await this.sidebarEdge.restore();
    }
}
