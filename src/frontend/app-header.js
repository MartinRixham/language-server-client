import { HeaderBar } from './lib/header-bar.js';
import { Button } from './lib/button.js';

import { HeaderTitle } from './header-title.js';

const APP_NAME = 'Language Server Client';

export class AppHeader extends HeaderBar {

    #back;

    #forward;

    #save;

    constructor(onOpenFolder, onBack, onForward, onSave, onSearch, onCloseSearch) {
        const back = new Button('Back (Alt+Left)', 'actions/go-previous-symbolic.svg', onBack);
        const forward = new Button('Forward (Alt+Right)', 'actions/go-next-symbolic.svg', onForward);
        const save = new Button('Save (Ctrl+S)', 'actions/document-save-symbolic.svg', onSave);

        super(
            APP_NAME,
            [new Button('Open Folder (Ctrl+O)', 'status/folder-open-symbolic.svg', onOpenFolder), back, forward],
            [save]
        );

        this.#back = back;
        this.#forward = forward;
        this.#save = save;
        this.title = new HeaderTitle(APP_NAME, onSearch, onCloseSearch);
        this.showTrail(false, false);
        save.sensitive = false;
    }

    // Shows whether there are files to go back and forward to.
    showTrail(canGoBack, canGoForward) {
        this.#back.sensitive = canGoBack;
        this.#forward.sensitive = canGoForward;
    }

    // In place of HeaderBar's, whose text is fixed.
    title;

    // Shows the search bar in place of the title, and gives it the focus.
    openSearch() {
        this.title.openSearch();
    }

    closeSearch() {
        this.title.closeSearch();
    }

    // Shows the file being edited, if any, here and as the window's title.
    show(name, modified) {
        const heading = name ? `${modified ? '• ' : ''}${name}` : APP_NAME;
        this.title.heading = heading;
        this.#save.sensitive = modified;
        document.title = name ? `${heading} — ${APP_NAME}` : APP_NAME;
    }
}
