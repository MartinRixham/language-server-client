import Gio from 'gi://Gio';
import Adw from 'gi://Adw?version=1';

Gio._promisify(Adw.AlertDialog.prototype, 'choose');

export function closeApi() {
    return {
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
