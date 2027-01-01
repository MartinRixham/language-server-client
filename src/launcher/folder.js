import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

Gio._promisify(Gtk.FileDialog.prototype, 'select_folder');

import { isRepository } from './files.js';

const GROUP = 'folder';

function describe(file) {
    const path = file.get_path();

    return { path, name: file.get_basename(), repository: !!path && isRepository(path) };
}

// Choosing the folder to work in, which is kept between runs beside
// Prakriti's window state, in $XDG_STATE_HOME/<id>.
export function folderApi(id) {
    const statePath = GLib.build_filenamev([GLib.get_user_state_dir(), id, 'folder.ini']);

    function save(path) {
        const state = new GLib.KeyFile();
        state.set_string(GROUP, 'path', path);
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(statePath), 0o700);
            state.save_to_file(statePath);
        }
        catch (e) {
            logError(e, `Saving ${statePath}`);
        }
    }

    return {
        // { path, name, repository }, or null if the user chose none.
        async chooseFolder() {
            const dialog = new Gtk.FileDialog({ title: 'Open Folder' });
            let folder;
            try {
                folder = await dialog.select_folder(Gio.Application.get_default().active_window, null);
            }
            catch (e) {
                if (e.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED)) return null;
                throw e;
            }

            const chosen = describe(folder);

            if (!chosen.path) {
                throw new Error('The folder is not on this computer');
            }

            save(chosen.path);
            return chosen;
        },

        // { path, name, repository }, or null if there is no folder there.
        folderAt(path) {
            return GLib.file_test(path, GLib.FileTest.IS_DIR) ? describe(Gio.File.new_for_path(path)) : null;
        },

        // Has the folder be the one that lastFolder() gives.
        keepFolder(path) {
            save(path);
        },

        // The folder chosen last, or null if there is none or it has gone.
        lastFolder() {
            const state = new GLib.KeyFile();
            try {
                state.load_from_file(statePath, GLib.KeyFileFlags.NONE);
                const path = state.get_string(GROUP, 'path');
                return GLib.file_test(path, GLib.FileTest.IS_DIR) ? describe(Gio.File.new_for_path(path)) : null;
            }
            catch {
                return null;
            }
        },
    };
}
