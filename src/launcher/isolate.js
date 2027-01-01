import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const join = (...names) => GLib.build_filenamev(names);

// Where /etc/resolv.conf can lead, which says how to find what has a name.
const RESOLVERS = ['/run/systemd/resolve', '/run/NetworkManager/resolv.conf', '/run/resolvconf', '/run/netconfig'];

const isDirectory = (path) => GLib.file_test(path, GLib.FileTest.IS_DIR);

// Where a path leads, through any links, as Bubblewrap mounts nothing on a link.
function resolve(path) {
    const names = path.split('/');
    let resolved = '/';

    for (let links = 0; names.length;) {
        const name = names.shift();
        const next = name === '..' ? GLib.path_get_dirname(resolved) : join(resolved, name);

        if (!GLib.file_test(next, GLib.FileTest.IS_SYMLINK)) {
            resolved = next;
            continue;
        }

        // They can go round in a circle.
        if (++links > 40) return path;

        const target = GLib.file_read_link(next);
        names.unshift(...target.split('/').filter((part) => part !== '.'));
        if (target.startsWith('/')) resolved = '/';
    }

    return resolved;
}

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

// Where a server keeps what it has found in a project, which is `at` a path in the first
// directory up from the folder that has any of the files it is kept `beside`. None if
// there is a link on the way, as a project could have one to anything of the user's.
export function keptIn(folder, { beside, at }, home = GLib.get_home_dir()) {
    const top = enclosing(folder, home);

    for (let directory = folder; ; directory = GLib.path_get_dirname(directory)) {
        if (beside.some((name) => GLib.file_test(join(directory, name), GLib.FileTest.EXISTS))) {
            const kept = join(directory, at);
            return resolve(kept) === join(resolve(directory), at) ? [kept] : [];
        }

        if (directory === top || directory === '/') return [];
    }
}

// Has Bubblewrap run a command that can read what the user can, but for what is hidden
// in their home, and can change nothing. Nor can it tell anyone of what it reads: it
// has no network, and none of the sockets by which it could ask another program to do
// any of that. It is still to see what is at the paths it `reads`, wherever those are.
// One that is to have the `network` could tell of what it can read, but that is less.
// In the home, it can also read what is at `sees`, if that is there, and change what
// is in the directories at `writes`, which are made if they are not. Those can also be
// whole paths, to be elsewhere.
export function isolate(argv, reads, {
    network = false, sees = [], writes = [], home = GLib.get_home_dir(),
} = {}) {
    // What a link leads to is hidden, and the link left. Some lead to /dev/null, or to
    // what comes with the system, which it needs and is no secret.
    const hide = (path) => {
        const at = resolve(path);
        const isAround = `${resolve(home)}/`.startsWith(`${at}/`) || at === '/';

        if (!GLib.file_test(at, GLib.FileTest.EXISTS) || isAround || /^\/(dev|proc|usr)(\/|$)/.test(at)) return [];

        return isDirectory(at) ? ['--tmpfs', at] : ['--ro-bind', '/dev/null', at];
    };

    // Where to mount what is to be seen. Links in what is hidden are not there to follow.
    const placeOf = (path) => {
        if (!path.startsWith(`${home}/.`)) return resolve(path);

        const [name, ...rest] = path.slice(home.length + 1).split('/');
        return join(resolve(join(home, name)), ...rest);
    };

    const inHome = (name) => join(home, name);

    const written = writes.map((path) => (path.startsWith('/') ? path : inHome(path)));

    for (const path of written) {
        GLib.mkdir_with_parents(path, 0o700);
    }

    return [
        'bwrap', '--die-with-parent', '--new-session',
        ...(network ? [] : ['--unshare-net']), '--unshare-pid', '--unshare-ipc',
        '--ro-bind', '/', '/',
        '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/run',
        // Where a disk is that was plugged in.
        '--ro-bind-try', '/run/media', '/run/media',
        ...(network ? RESOLVERS : []).flatMap((path) => ['--ro-bind-try', path, path]),
        ...hiddenIn(home).flatMap((name) => hide(inHome(name))),
        ...sees.map(inHome).flatMap((path) => ['--ro-bind-try', path, placeOf(path)]),
        ...reads.flatMap((path) => ['--ro-bind', path, placeOf(path)]),
        ...written.flatMap((path) => ['--bind', path, placeOf(path)]),
        '--chdir', '/',
        ...argv,
    ];
}
