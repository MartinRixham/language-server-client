import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';

import { DOWNLOADS } from './cache.js';
import { outputOf } from './process.js';

Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');

// The language servers that do not come with the app are downloaded once they are
// needed, if the user agrees. Meson's wraps say where from, and what is to be there,
// as they do for a build that includes them. In the source this is a link to those.
const WRAPS = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('../wraps').get_path();

const CHUNK = 256 * 1024;

// How long to wait for a site that says nothing, in seconds.
const TIMEOUT = 60;

// Where in what is downloaded the part is that the app looks for, as src/servers links
// to it. A `*` is the only directory, which has the version in its name.
const INSIDE = {
    'bash-language-server': 'extension',
    'clangd-{arch}': '*',
    'node-{arch}': '*',
    'pyright': 'package',
    'rust-analyzer-{arch}': 'extension/server',
    'shellcheck-{arch}': '*',
    'typescript-{arch}': 'package',
    'vscode-css': 'extension/server/dist/node',
    'vscode-json': 'extension/server/dist/node',
};

const LIBATOMIC = 'libatomic-{arch}';

const join = (...names) => GLib.build_filenamev(names);

const metered = () => Gio.NetworkMonitor.get_default().get_network_metered();

const exists = (path) => GLib.file_test(path, GLib.FileTest.EXISTS);

const read = (path) => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

async function run(...argv) {
    if (await outputOf(argv) === null) {
        throw new Error(`${argv[0]} failed`);
    }
}

// What a server is made of: itself, its tools, and Node if it is a script.
function partsOf({ bundled, tools = {} }) {
    const programs = [bundled, ...Object.values(tools)];

    return [
        ...programs.map((path) => path.split('/')[0]),
        ...(bundled.endsWith('.js') ? ['node-{arch}', LIBATOMIC] : []),
    ];
}

// { url, filename, hash }, or null if there is none for this processor.
function wrapOf(wraps, name) {
    const path = join(wraps, `${name}.wrap`);
    if (!exists(path)) return null;

    const wrap = new GLib.KeyFile();
    wrap.load_from_file(path, GLib.KeyFileFlags.NONE);
    const [url, filename, hash] = ['source_url', 'source_filename', 'source_hash']
        .map((key) => wrap.get_string('wrap-file', key));

    return { url, filename, hash };
}

// Downloads to a path, and fails unless it is what it should be.
async function fetch(session, { url, hash }, path) {
    const message = Soup.Message.new('GET', url);
    const input = await session.send_async(message, GLib.PRIORITY_DEFAULT, null);

    const sum = new GLib.Checksum(GLib.ChecksumType.SHA256);

    try {
        if (message.get_status() !== Soup.Status.OK) {
            throw new Error(`${url}: ${message.get_status()} ${message.get_reason_phrase()}`);
        }

        const output = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.PRIVATE, null);

        for (;;) {
            const bytes = await input.read_bytes_async(CHUNK, GLib.PRIORITY_DEFAULT, null);
            if (!bytes.get_size()) break;

            sum.update(bytes.toArray());
            output.write_all(bytes.toArray(), null);
        }

        output.close(null);
    }
    finally {
        // Until then others from the same site may have to wait.
        input.close(null);
    }

    if (sum.get_string() !== hash) {
        throw new Error(`${url} is not what it was`);
    }
}

function unpack(path, directory) {
    if (!path.endsWith('.zip')) return run('tar', '--no-same-owner', '-xf', path, '-C', directory);

    return GLib.find_program_in_path('unzip') ? run('unzip', '-q', path, '-d', directory)
        : run('bsdtar', '-xf', path, '-C', directory);
}

// The directory in what was unpacked that is to be kept.
function keptOf(part, unpacked) {
    if (part === LIBATOMIC) {
        // It comes with others, which are not to be used in place of the system's.
        const kept = join(unpacked, 'kept');
        GLib.mkdir_with_parents(kept, 0o700);
        Gio.File.new_for_path(join(unpacked, 'lib', 'libatomic.so.1')).copy(
            Gio.File.new_for_path(join(kept, 'libatomic.so.1')), Gio.FileCopyFlags.NONE, null, null);

        return kept;
    }

    const inside = INSIDE[part] ?? '';
    if (inside !== '*') return join(unpacked, inside);

    const [only] = Gio.File.new_for_path(unpacked)
        .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);

    return join(unpacked, only.get_name());
}

// Gets the servers that the wraps in one directory are for, and keeps them in another.
export class Downloader {

    #directory;

    #wraps;

    #isMetered;

    #session = new Soup.Session({ timeout: TIMEOUT });

    // What is being downloaded, by name, as some servers share Node.
    #fetching = new Map();

    constructor(directory = DOWNLOADS, wraps = WRAPS, isMetered = metered) {
        this.#directory = directory;
        this.#wraps = wraps;
        this.#isMetered = isMetered;
    }

    // Whether a server is there, once this is done. If it is not, it is downloaded if
    // the `user` is given and agrees: { agrees, tell }. `agrees` gives a promise of
    // whether they do, and `tell` is called with what they are to know.
    async get(server, user = null) {
        if (!server.bundled) return false;

        const arch = await outputOf(['uname', '-m']);
        const parts = partsOf(server).map((part) => {
            const name = part.replace('{arch}', arch);
            return { part, name, wrap: wrapOf(this.#wraps, name) };
        });
        if (!parts.every(({ wrap }) => wrap)) return false;

        const missing = parts.filter((each) => !this.#has(each));
        if (!missing.length) return true;
        if (!user) return false;

        if (this.#isMetered()) {
            user.tell(`${server.name} has not been downloaded, as this connection is metered`);
            return false;
        }

        if (!await user.agrees()) return false;

        user.tell(`Downloading ${server.name}, to understand the code…`);

        try {
            await Promise.all(missing.map((each) => this.#fetchOnce(each)));
            this.#makeExecutable(server, arch);
        }
        catch (e) {
            logError(e, `Downloading ${server.name}`);
            user.tell(`${server.name} could not be downloaded`);
            return false;
        }

        user.tell(`${server.name} is ready`);

        return true;
    }

    // This is written last, and says which version is there.
    #markOf(name) {
        return join(this.#directory, `${name}.sha256`);
    }

    #has({ name, wrap }) {
        const mark = this.#markOf(name);

        return exists(mark) && exists(join(this.#directory, name)) && read(mark) === wrap.hash;
    }

    #fetchOnce(each) {
        const { name } = each;

        if (!this.#fetching.has(name)) {
            this.#fetching.set(name, this.#fetch(each).finally(() => this.#fetching.delete(name)));
        }

        return this.#fetching.get(name);
    }

    async #fetch({ part, name, wrap }) {
        const making = join(this.#directory, `.${name}`);

        try {
            // One may have been left, if the app was stopped.
            await run('rm', '-rf', '--', making);
            const archive = join(making, wrap.filename);
            const unpacked = join(making, 'unpacked');
            GLib.mkdir_with_parents(unpacked, 0o700);
            await fetch(this.#session, wrap, archive);
            await unpack(archive, unpacked);

            const kept = keptOf(part, unpacked);
            const place = join(this.#directory, name);
            GLib.unlink(this.#markOf(name));
            await run('rm', '-rf', '--', place);
            Gio.File.new_for_path(kept).move(Gio.File.new_for_path(place), Gio.FileCopyFlags.NONE, null, null);
            GLib.file_set_contents(this.#markOf(name), wrap.hash);
        }
        finally {
            await run('rm', '-rf', '--', making);
        }
    }

    // Not every zip says which of its files are.
    #makeExecutable({ bundled, tools = {} }, arch) {
        for (const program of [bundled, ...Object.values(tools)]) {
            const path = join(this.#directory, program.replace('{arch}', arch));

            if (GLib.file_test(path, GLib.FileTest.IS_REGULAR) && !path.endsWith('.js')) {
                GLib.chmod(path, 0o700);
            }
        }
    }
}

const GROUP = 'servers';

// Whether the user has agreed to download servers, which is kept between runs beside
// Prakriti's window state, in $XDG_STATE_HOME/<id>.
export function downloadConsent(id, stateDirectory = GLib.get_user_state_dir()) {
    const statePath = join(stateDirectory, id, 'servers.ini');

    return {
        isGiven() {
            const state = new GLib.KeyFile();
            try {
                state.load_from_file(statePath, GLib.KeyFileFlags.NONE);
                return state.get_boolean(GROUP, 'download');
            }
            catch {
                return false;
            }
        },

        give() {
            const state = new GLib.KeyFile();
            state.set_boolean(GROUP, 'download', true);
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
