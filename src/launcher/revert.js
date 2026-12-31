import Gio from 'gi://Gio';
import Adw from 'gi://Adw?version=1';

Gio._promisify(Adw.AlertDialog.prototype, 'choose');

export function revertApi() {
    return {
        // Whether the user agrees to lose the changes to a file or directory.
        async askToRevert(name) {
            const dialog = new Adw.AlertDialog({
                heading: 'Revert Changes?',
                body: `“${name}” will go back to how it was last committed, and its changes will be lost. `
                    + 'New files are kept, but not staged.',
                close_response: 'cancel',
                default_response: 'cancel',
            });
            dialog.add_response('cancel', '_Cancel');
            dialog.add_response('revert', '_Revert');
            dialog.set_response_appearance('revert', Adw.ResponseAppearance.DESTRUCTIVE);

            return await dialog.choose(Gio.Application.get_default().active_window, null) === 'revert';
        },
    };
}
