import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf } from './cache.js';
import { enclosing, isolate, keptIn } from './isolate.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

// The servers that come with the app, which Meson downloads. In the source they
// are links to those, so there may be none.
const SERVERS = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('../servers').get_path();

// Runs a command outside Flatpak's sandbox, where the compilers and packages are
// that a server needs to understand the user's code.
const ON_HOST = ['flatpak-spawn', '--host', '--watch-bus', '--directory=/'];

// Has Landlock let a server run no program but its own, at `path`. That has to be
// statically linked, or its loader would be another. If the system cannot do this,
// the server does not start.
const confine = (path) => ['setpriv', '--landlock-access', 'fs:execute',
    '--landlock-rule', `path-beneath:execute:${path}`];

// What runs a command where the user's programs are.
export const onHost = (argv) => (GLib.getenv('FLATPAK_ID') ? [...ON_HOST, ...argv] : argv);

// What a command prints, or null if it fails, or is not there.
export async function outputOf(argv) {
    if (!GLib.find_program_in_path(argv[0])) return null;

    const process = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const [output] = await process.communicate_utf8_async(null, null);

    return process.get_successful() ? output.trim() : null;
}

// Where the host has a file of the app's, given where the sandbox does.
export function hostPath(path, info = '/.flatpak-info') {
    const instance = new GLib.KeyFile();
    instance.load_from_file(info, GLib.KeyFileFlags.NONE);

    return path.replace(/^\/app(?=\/)/, () => instance.get_string('Instance', 'app-path'));
}

// What starts the copy of a server that is in `directory`, or null if it is not
// there. `place` gives where a file is to what will run it.
export function bundledCommand({ command, bundled, tools = {}, confined }, directory, arch, place = (path) => path) {
    if (!bundled) return null;

    const pathOf = (name) => GLib.build_filenamev([directory, name.replace('{arch}', arch)]);
    const runs = (path) => GLib.file_test(path, GLib.FileTest.IS_EXECUTABLE);

    const server = pathOf(bundled);
    const node = pathOf('node-{arch}/bin/node');
    const script = server.endsWith('.js');

    if (!GLib.file_test(server, GLib.FileTest.EXISTS) || !runs(script ? node : server)) return null;

    const variables = Object.entries(tools)
        .map(([variable, tool]) => [variable, pathOf(tool)])
        .filter(([, path]) => runs(path))
        .map(([variable, path]) => `${variable}=${place(path)}`);

    // Node needs this library, which not every system has.
    const libraries = pathOf('libatomic-{arch}');

    if (script && GLib.file_test(`${libraries}/libatomic.so.1`, GLib.FileTest.EXISTS)) {
        variables.push(`LD_LIBRARY_PATH=${place(libraries)}`);
    }

    return [
        ...(variables.length ? ['env', ...variables] : []),
        ...(confined ? confine(place(server)) : []),
        ...(script ? [node, server] : [server]).map(place),
        ...command.slice(1),
    ];
}

// Where the host has the program that is the app's own copy of a server, or null if
// there is none.
export async function bundledServer({ bundled }) {
    const path = GLib.build_filenamev([SERVERS, bundled.replace('{arch}', await outputOf(['uname', '-m']))]);
    if (!GLib.file_test(path, GLib.FileTest.IS_EXECUTABLE)) return null;

    return GLib.getenv('FLATPAK_ID') ? hostPath(path) : path;
}

// What has the user's own compiler run a server for a folder, or null if it is not
// there, or too old.
async function ownCommand({ bundled, own: { version, atLeast, command } }, folder) {
    const server = await bundledServer({ bundled });
    const [found] = (server && await outputOf(onHost(version)))?.match(/\d+/) ?? [];
    if (!(Number(found) >= atLeast)) return null;

    const { built } = cacheOf(folder, 'own');
    GLib.mkdir_with_parents(built, 0o700);

    return onHost(command({ server, built }));
}

// Has a server run isolated, if it is to be and the system can do that. Some do not let a
// program make a sandbox, or have no Bubblewrap. `reads` is where the server is, if it
// may be hidden, and `trial` is a command that fails if it cannot be run in there.
async function isolated({ isolated: options }, argv, folder, { reads = [], trial = ['true'] }) {
    if (!options || !folder) return argv;

    const { writes = [], keeps } = options;
    const seen = [...reads, enclosing(folder)];
    const all = { ...options, writes: [...writes, ...(keeps ? keptIn(folder, keeps) : [])] };
    const works = await outputOf(onHost(isolate(trial, seen, all))) !== null;

    return works ? isolate(argv, seen, all) : argv;
}

// What starts a server for a folder: the app's own copy, or else the user's. Null if
// there is neither.
export async function findServer(server, folder) {
    if (server.own) return ownCommand(server, folder);

    const sandboxed = !!GLib.getenv('FLATPAK_ID');
    const bundled = bundledCommand(server, SERVERS, await outputOf(['uname', '-m']),
        sandboxed ? (path) => hostPath(path) : undefined);
    const [program, ...args] = server.command;
    const own = (path) => path && [
        ...(server.confined ? confine(path) : []), ...(server.ownCommand?.(path, folder) ?? [path]), ...args,
    ];

    if (bundled) {
        return onHost(await isolated(server, bundled, folder, { reads: [sandboxed ? hostPath(SERVERS) : SERVERS] }));
    }

    const path = sandboxed
        ? await outputOf([...ON_HOST, 'sh', '-c', 'command -v "$1"', 'sh', program])
        : GLib.find_program_in_path(program);
    const command = own(path);
    if (!command) return null;

    // The user's own can be anywhere, and need things that are hidden.
    return onHost(server.isolated?.ownToo
        ? await isolated(server, command, folder, { trial: [path, '--version'] })
        : command);
}
