import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'query_info_async');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'close_async');

const MAX_SIZE = 5 * 1024 * 1024;

const BATCH = 200;

// How many directories to look inside at once, as each takes a file descriptor.
const LOOKS = 50;

// Version control's own files are no use in the tree.
const HIDDEN = new Set(['.git']);

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compare(a, b) {
    return b.directory - a.directory || byName.compare(a.name, b.name);
}

// The name and path of the directory that is all there is in another, or null. A
// link does not count, as it could go round in circles, but .git does, so that a
// repository keeps a row of its own.
async function onlyDirectoryIn(path) {
    try {
        const directory = Gio.File.new_for_path(path);
        const enumerator = await directory.enumerate_children_async(
            'standard::name,standard::display-name,standard::type',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, null);
        const infos = await enumerator.next_files_async(2, GLib.PRIORITY_DEFAULT, null);
        await enumerator.close_async(GLib.PRIORITY_DEFAULT, null);

        if (infos.length !== 1 || infos[0].get_file_type() !== Gio.FileType.DIRECTORY) return null;

        return {
            name: infos[0].get_display_name(),
            path: directory.get_child(infos[0].get_name()).get_path(),
        };
    }
    catch {
        // It may be gone already, or not be the user's to read.
        return null;
    }
}

// The entry for a directory, or if all there is in it is another, for the
// innermost of those, as a/b/c. `top` is then the path of the outermost.
async function collapse(entry, onList) {
    const names = [entry.name];
    let { path } = entry;

    for (;;) {
        const only = await onlyDirectoryIn(path);
        if (!only) break;

        onList(path);
        names.push(only.name);
        path = only.path;
    }

    return names.length > 1 ? { ...entry, name: names.join('/'), path, top: entry.path } : entry;
}

// The bytes as text, or an error if they are not UTF-8 or the text could
// not be written back as it was.
function decode(bytes) {
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    }
    catch {
        throw new Error('Not a text file');
    }

    if (text.includes('\0')) {
        throw new Error('Not a text file');
    }

    return text;
}

// Whether the folder is the top of a Git working tree. In a submodule or a
// linked worktree, .git is a file.
export function isRepository(path) {
    return Gio.File.new_for_path(path).get_child('.git').query_exists(null);
}

// What the page can do with files, through app.api.call(). onList(path) is called
// with each directory it looks in.
export function fileApi(onList = () => { }) {
    return {
        // [{ name, path, directory }], directories first. One that has only another
        // directory in it is collapsed with that, and also has a `top`.
        async listDirectory(path) {
            // First, or a change could come between.
            onList(path);

            const directory = Gio.File.new_for_path(path);
            const enumerator = await directory.enumerate_children_async(
                'standard::name,standard::display-name,standard::type,standard::is-symlink',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);
            const entries = [];
            const links = new Set();

            for (;;) {
                const infos = await enumerator.next_files_async(BATCH, GLib.PRIORITY_DEFAULT, null);
                if (!infos.length) break;

                for (const info of infos) {
                    if (HIDDEN.has(info.get_name())) continue;

                    const entry = {
                        name: info.get_display_name(),
                        path: directory.get_child(info.get_name()).get_path(),
                        directory: info.get_file_type() === Gio.FileType.DIRECTORY,
                    };
                    entries.push(entry);

                    if (info.get_is_symlink()) {
                        links.add(entry);
                    }
                }
            }

            await enumerator.close_async(GLib.PRIORITY_DEFAULT, null);
            entries.sort(compare);

            const collapsed = [];
            for (let i = 0; i < entries.length; i += LOOKS) {
                collapsed.push(...await Promise.all(entries.slice(i, i + LOOKS).map((entry) =>
                    (entry.directory && !links.has(entry) ? collapse(entry, onList) : entry))));
            }

            return collapsed;
        },

        // { text, etag }. The etag stands for the file's state on disk.
        async readFile(path) {
            const file = Gio.File.new_for_path(path);
            const info = await file.query_info_async('standard::type,standard::size',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);

            // Reading a pipe or a device might never end.
            if (info.get_file_type() !== Gio.FileType.REGULAR) {
                throw new Error('Not a regular file');
            }

            if (info.get_size() > MAX_SIZE) {
                throw new Error('The file is too large');
            }

            const [bytes, etag] = await file.load_contents_async(null);
            return { text: decode(bytes), etag };
        },

        // Writes the file if it is still as `etag` has it, or whatever its
        // state when that is null. { etag } is its new state, or
        // { conflict: true } if something else has changed it.
        async writeFile(path, text, etag = null) {
            const bytes = new GLib.Bytes(new TextEncoder().encode(text));
            try {
                const result = await Gio.File.new_for_path(path)
                    .replace_contents_bytes_async(bytes, etag, false, Gio.FileCreateFlags.NONE, null);
                return { etag: [result].flat().at(-1) };
            }
            catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.WRONG_ETAG)) {
                    return { conflict: true };
                }

                throw e;
            }
        },
    };
}
