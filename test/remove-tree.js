import Gio from 'gi://Gio';

export function removeTree(file) {
    if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY) {
        for (const info of file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)) {
            removeTree(file.get_child(info.get_name()));
        }
    }
    file.delete(null);
}
