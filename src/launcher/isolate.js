import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const join = (...names) => GLib.build_filenamev(names);

const isDirectory = (path) => GLib.file_test(path, GLib.FileTest.IS_DIR);

// The names in a directory that starts with a dot, which is where programs keep what
// they are told and trusted with, such as keys.
const hiddenIn = (directory) => [...Gio.File.new_for_path(directory).enumerate_children('standard::name',
    Gio.FileQueryInfoFlags.NONE, null)].map((info) => info.get_name()).filter((name) => name.startsWith('.'));

// The highest directory that a folder is in, short of the user's home, which is the top
// of a repository or package. What the folder uses can be anywhere in it.
export function enclosing(folder, home = GLib.get_home_dir()) {
    let highest = folder;

    for (let directory = folder; directory !== home && directory !== '/'; directory = GLib.path_get_dirname(directory)) {
        if (['.git', 'package.json'].some((name) => GLib.file_test(join(directory, name), GLib.FileTest.EXISTS))) {
            highest = directory;
        }
    }

    return highest;
}

// Has Bubblewrap run a command that can read what the user can, but for what is hidden
// in their home, and can change nothing. Nor can it tell anyone of what it reads: it
// has no network, and none of the sockets by which it could ask another program to do
// any of that. It is still to see what is at the paths it `reads`, wherever those are.
export function isolate(argv, reads, home = GLib.get_home_dir()) {
    const hide = (path) => (isDirectory(path) ? ['--tmpfs', path] : ['--ro-bind', '/dev/null', path]);

    return [
        'bwrap', '--die-with-parent', '--new-session',
        '--unshare-net', '--unshare-pid', '--unshare-ipc',
        '--ro-bind', '/', '/',
        '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/run',
        // Where a disk is that was plugged in.
        '--ro-bind-try', '/run/media', '/run/media',
        ...hiddenIn(home).flatMap((name) => hide(join(home, name))),
        ...reads.flatMap((path) => ['--ro-bind', path, path]),
        '--chdir', '/',
        ...argv,
    ];
}
