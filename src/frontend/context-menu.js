const POPUP_ID = 'context-menu';

let shown = null;

let listening = false;

function listen() {
    if (listening) return;

    listening = true;

    window.addEventListener('apppopup', ({ detail }) => {
        if (detail.id === POPUP_ID && detail.type === 'activate') {
            shown?.activate(detail.value);
        }
    });
}

// Opens one of Prakriti's menus at a point on the page. Its MenuButton opens
// them only from a button. It has no arrow, as context menus do not in GTK.
export function openContextMenu(menu, x, y) {
    listen();
    shown = menu;

    window.webkit.messageHandlers.appPopup.postMessage({
        type: 'open',
        id: POPUP_ID,
        page: menu.page(),
        anchor: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
        data: menu.data(),
        arrow: false,
    });
}
