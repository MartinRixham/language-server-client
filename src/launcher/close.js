import Gio from 'gi://Gio';
import Adw from 'gi://Adw?version=1';

Gio._promisify(Adw.AlertDialog.prototype, 'choose');

// Keeps the window open while the page has unsaved changes. Closing it then
// runs the page's action win.confirm-close instead, which asks the user and
// closes the window itself.
export function closeApi() {
    let modified = false;

    const watched = new WeakSet();

    return {
        setModified(value) {
            modified = !!value;

            const win = Gio.Application.get_default().get_windows()[0];
            if (win && !watched.has(win)) {
                watched.add(win);
                win.connect('close-request', () => {
                    if (modified) {
                        win.lookup_action('confirm-close').activate(null);
                    }

                    return modified;
                });
            }
        },

        // 'save', 'discard' or 'cancel', for the named files.
        async askToSave(names) {
            const dialog = new Adw.AlertDialog({
                heading: 'Save Changes?',
                body: `Changes that are not saved will be lost.\n\n${names.join('\n')}`,
                close_response: 'cancel',
                default_response: 'save',
            });
            dialog.add_response('cancel', '_Cancel');
            dialog.add_response('discard', '_Discard');
            dialog.add_response('save', '_Save');
            dialog.set_response_appearance('discard', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.set_response_appearance('save', Adw.ResponseAppearance.SUGGESTED);

            return dialog.choose(Gio.Application.get_default().active_window, null);
        },
    };
}
