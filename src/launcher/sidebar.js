import GLib from 'gi://GLib';

const GROUP = 'sidebar';

// The width the user gave the side bar, which is kept between runs beside
// Prakriti's window state, in $XDG_STATE_HOME/<id>.
export function sidebarApi(id, stateDirectory = GLib.get_user_state_dir()) {
    const statePath = GLib.build_filenamev([stateDirectory, id, 'sidebar.ini']);

    return {
        // In pixels, or null if the user has not changed it.
        sidebarWidth() {
            const state = new GLib.KeyFile();
            try {
                state.load_from_file(statePath, GLib.KeyFileFlags.NONE);
                const width = state.get_integer(GROUP, 'width');
                return width > 0 ? width : null;
            }
            catch {
                return null;
            }
        },

        saveSidebarWidth(width) {
            const state = new GLib.KeyFile();
            state.set_integer(GROUP, 'width', width);
            try {
                GLib.mkdir_with_parents(GLib.path_get_dirname(statePath), 0o700);
                state.save_to_file(statePath);
            }
            catch (e) {
                logError(e, `Saving ${statePath}`);
            }
        },
    };
}
