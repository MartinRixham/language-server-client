import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf, DOWNLOADS } from './cache.js';
import { Downloader } from './download.js';
import { enclosing, isolate, keptIn } from './isolate.js';
import { encodeMessage } from './message-reader.js';
import { outputOf } from './process.js';

Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.OutputStream.prototype, 'write_all_async');

// How long a server has to answer, in milliseconds.
const ANSWER_TIME = 10_000;

const downloader = new Downloader();

// Gives a server that did not come with the app, as Downloader's get does.
export const download = (server, user) => downloader.get(server, user);

// The servers that come with the app, if it was built with them, which Meson downloads.
// In the source they are links to those, so there may be none.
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

// Where the host has the program that is the app's own copy of a server, or the one that
// was downloaded, or null if there is neither. `get` has it downloaded if it has to be.
export async function bundledServer(server, get = () => download(server)) {
    const name = server.bundled.replace('{arch}', await outputOf(['uname', '-m']));
    const path = GLib.build_filenamev([SERVERS, name]);

    if (GLib.file_test(path, GLib.FileTest.IS_EXECUTABLE)) {
        return GLib.getenv('FLATPAK_ID') ? hostPath(path) : path;
    }

    return await get() ? GLib.build_filenamev([DOWNLOADS, name]) : null;
}

// What has the user's own compiler run a server for a folder, or null if it is not
// there, or too old.
async function ownCommand(server, folder, get) {
    const { version, atLeast, command } = server.own;
    const [found] = (await outputOf(onHost(version)))?.match(/\d+/) ?? [];
    if (!(Number(found) >= atLeast)) return null;

    const path = await bundledServer(server, get);
    if (!path) return null;

    const { built } = cacheOf(folder, 'own');
    GLib.mkdir_with_parents(built, 0o700);

    return onHost(command({ server: path, built }));
}

// Whether a command starts a server. The user's own may be too old to be one, or be
// there only to say that it is not installed, as rustup's is.
export async function answers(argv) {
    let process;

    try {
        process = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE
            | Gio.SubprocessFlags.STDERR_SILENCE);
    }
    catch {
        return false;
    }

    let timer;
    const late = new Promise((resolve) => {
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ANSWER_TIME, () => {
            timer = null;
            resolve(false);
            return GLib.SOURCE_REMOVE;
        });
    });

    const asked = async () => {
        await process.get_stdin_pipe().write_all_async(encodeMessage({
            jsonrpc: '2.0', id: 1, method: 'initialize', params: { processId: null, rootUri: null, capabilities: {} },
        }), GLib.PRIORITY_DEFAULT, null);
        const bytes = await process.get_stdout_pipe().read_bytes_async(64, GLib.PRIORITY_DEFAULT, null);

        return new TextDecoder().decode(bytes.toArray()).startsWith('Content-');
    };

    try {
        // It can go before it has read anything.
        return await Promise.race([asked().catch(() => false), late]);
    }
    finally {
        if (timer) {
            GLib.source_remove(timer);
        }

        process.force_exit();
    }
}

// What has a server run isolated, or null if it is not to be, or the system cannot do
// that. Some do not let a program make a sandbox, or have no Bubblewrap. `reads` is
// where the server is, if it may be hidden.
async function isolated({ isolated: options }, argv, folder, reads = []) {
    if (!options || !folder) return null;

    const { writes = [], keeps } = options;
    const seen = [...reads, enclosing(folder)];
    const all = { ...options, writes: [...writes, ...(keeps ? keptIn(folder, keeps) : [])] };
    const works = await outputOf(onHost(isolate(['true'], seen, all))) !== null;

    return works ? isolate(argv, seen, all) : null;
}

// What starts the user's own copy of a server, or null if there is none.
async function ownServer({ command: [program, ...args], confined, ownCommand: commandOf }, folder) {
    const path = GLib.getenv('FLATPAK_ID')
        ? await outputOf([...ON_HOST, 'sh', '-c', 'command -v "$1"', 'sh', program])
        : GLib.find_program_in_path(program);

    return path && [...(confined ? confine(path) : []), ...(commandOf?.(path, folder) ?? [path]), ...args];
}

// What starts a server for a folder: the copy that came with the app, or else the
// user's own, or else one that is downloaded, which `get` does if it has to. Null if
// there is none.
//
// The user's own can be anywhere, and need things that are hidden. If it does not work
// isolated, one that is downloaded is better, and it is run as it is only without that.
export async function findServer(server, folder, get = () => download(server)) {
    if (server.own) return ownCommand(server, folder, get);

    const arch = await outputOf(['uname', '-m']);
    const copyIn = async (directory, place) => {
        const argv = bundledCommand(server, directory, arch, place);
        return argv && onHost(await isolated(server, argv, folder, [place(directory)]) ?? argv);
    };

    const bundled = await copyIn(SERVERS, GLib.getenv('FLATPAK_ID') ? (path) => hostPath(path) : (path) => path);
    if (bundled) return bundled;

    const own = await ownServer(server, folder);
    if (!server.bundled) return own && onHost(own);

    const kept = own && await isolated(server, own, folder);
    if (own && await answers(onHost(kept ?? own))) return onHost(kept ?? own);

    if (await get()) return copyIn(DOWNLOADS, (path) => path);

    return kept && await answers(onHost(own)) ? onHost(own) : null;
}
