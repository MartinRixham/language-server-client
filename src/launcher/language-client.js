import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { typeIn } from './hover.js';
import { encodeMessage, MessageReader } from './message-reader.js';
import { Trials } from './trials.js';

Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.OutputStream.prototype, 'write_all_async');

const CHUNK = 64 * 1024;

// How long a server has to exit when asked to, in milliseconds.
const EXIT_TIME = 2000;

const METHOD_NOT_FOUND = -32601;

// The server had something better to do, or was still reading what has changed,
// and is to be asked again.
const SERVER_CANCELLED = -32802;
const CONTENT_MODIFIED = -32801;
const RETRY_DELAY = 500;
const MAX_RETRIES = 5;

// Of the protocol's severities. The last, 4, is a hint, which is no problem.
const SEVERITIES = [undefined, 'error', 'warning', 'info'];

const CAPABILITIES = {
    general: { positionEncodings: ['utf-16'] },
    textDocument: {
        synchronization: { didSave: true },
        // Though it is not shown. Otherwise clangd gives it as problems of their own.
        publishDiagnostics: { versionSupport: true, relatedInformation: true },
        diagnostic: { relatedInformation: true },
        references: {},
        definition: {},
        // As code is marked in it.
        hover: { contentFormat: ['markdown'] },
    },
    workspace: {
        workspaceFolders: true,
        diagnostics: { refreshSupport: true },
    },
};

const uriOf = (path) => Gio.File.new_for_path(path).get_uri();

// Servers differ in which characters they escape. Null if it is not a file.
const pathOf = (uri) => Gio.File.new_for_uri(uri).get_path();

// From the start of a text to its end.
function rangeOf(text) {
    const lines = text.split('\n');

    return { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1).length } };
}

const placeOf = ({ line, character }) => ({ line, column: character });

const delay = (time) => new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, time, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    });
});

function problemOf({ range, severity = 1, message, source }) {
    return {
        start: placeOf(range.start),
        end: placeOf(range.end),
        severity: SEVERITIES[severity],
        // It can be Markdown, in a later version of the protocol.
        message: message?.value ?? message,
        source: source ?? null,
    };
}

// Takes either of the protocol's forms of a place in a file, Location and
// LocationLink, with its `uri`.
function locationOf({ uri, range, targetUri = uri, targetSelectionRange = range }) {
    const { start, end } = targetSelectionRange;

    return { uri: targetUri, start: placeOf(start), end: placeOf(end) };
}

// Talks to one language server, about the files open in one folder.
export class LanguageClient {

    // Whether the server may still have something to say.
    running = true;

    #process;

    #folder;

    #onProblems;

    // By path: { version, text, saved, pushed, pulled }. What was `saved` is { version, text },
    // as far as is known. The last two are the problems
    // that the server gave without being asked, and when it was.
    #documents = new Map();

    // How many have lent the server each file that is not open, by path.
    #lent = new Map();

    // What to call with the response to each request, by its id.
    #requests = new Map();

    #lastId = 0;

    // What to send once the server is ready, or has taken in its settings; null when it has.
    // Those are in it too, as { settings }.
    #waiting = [];

    #writing = Promise.resolve();

    // How to ask for the text of what is defined where there is no file, if it can be,
    // and where that is kept: { schemes, request, read, directory }.
    #sources;

    // What the server calls what is kept there, by path.
    #kept = new Map();

    #onNotification;

    // What the server is told if it asks for its settings, by section, or undefined.
    #configuration;

    // Gives what that is to be for it to look at a file, by its path.
    #configurationFor;

    // Where a directory is that the server has elsewhere: { from, to }, if there is one.
    #moved;

    // Whether a change has to say what it is in place of, even if that is everything.
    #needsRange;

    // Whether the server answers what it is asked before it takes in a change.
    #late;

    // Resolves when it has taken in the last one.
    #settled = Promise.resolve();

    // Whether a notification says that the server knows the whole project, if it does say.
    #isReady;

    // Resolves when it does, or has gone. Until then it finds nothing, and does not say why.
    #ready;

    #setReady;

    // What has it look at its own settings, which it is not told are open.
    #trials;

    // The files that it reads from disk with the whole project, as in language-servers.js, and
    // what to call once one has changed, if it knows of the project: { names, changed, known, forget }.
    #builds;

    // The problems in those, by path. It can give them before they are open, and not again.
    #built = new Map();

    // Resolves when the server has gone.
    gone;

    #hasGone;

    // Whether it is to be asked for problems.
    #pulls = false;

    // A promise of what the server can do, which is nothing if it fails to start.
    #capabilities;

    // `argv` starts the server. onProblems(path, version, problems) is called
    // with all there are in an open file, each { start, end, severity, message,
    // source }, where start and end are { line, column }, from 0. The version is
    // the one they are of, as far as the server says. Any other notification is
    // given to onNotification(method, params).
    constructor(argv, folder, options, onProblems, {
        sources = null, onNotification = () => { }, configuration, moved, isReady, needsRange = false, late = false,
        besides = {}, builds = null, configurationFor = () => configuration,
    } = {}) {
        this.#configurationFor = configurationFor;
        this.#builds = builds;
        this.#trials = new Trials(besides, (...file) => this.provide(...file), (path) => this.#close(path));
        this.#needsRange = needsRange;
        this.#late = late;
        this.#isReady = isReady;
        this.#ready = isReady ? new Promise((resolve) => { this.#setReady = resolve; }) : Promise.resolve();
        this.#configuration = configuration;
        this.#moved = moved;
        this.#sources = sources;
        this.#onNotification = onNotification;
        this.gone = new Promise((resolve) => { this.#hasGone = resolve; });
        this.#folder = folder;
        this.#onProblems = onProblems;

        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE
                | Gio.SubprocessFlags.STDERR_SILENCE,
        });
        // What a server runs, such as Python, may load what is in its own
        // directory, so that is not the folder.
        launcher.set_cwd('/');
        this.#process = launcher.spawnv(argv);

        this.#listen();
        this.#capabilities = this.#initialise(options);
    }

    async #initialise(options) {
        const uri = uriOf(this.#folder);
        const response = await this.#request('initialize', {
            // In Flatpak, this would not be its id to the server.
            processId: null,
            clientInfo: { name: 'Language Server Client' },
            rootUri: uri,
            workspaceFolders: [{ uri, name: GLib.path_get_basename(this.#folder) }],
            initializationOptions: options,
            capabilities: {
                ...CAPABILITIES,
                workspace: { ...CAPABILITIES.workspace, ...(this.#configuration && { configuration: true }) },
                // It may be how it says that it is ready.
                ...(this.#isReady && { window: { workDoneProgress: true } }),
            },
        }, true);

        // It may have been stopped meanwhile.
        if (!response.result || !this.running) {
            this.stop();
            return {};
        }

        const { capabilities = {} } = response.result;
        this.#pulls = !!capabilities.diagnosticProvider;

        this.#write({ method: 'initialized', params: {} });
        this.#sendWaiting();
        this.#pullAll();

        return capabilities;
    }

    async #sendWaiting() {
        const waiting = this.#waiting;

        // It may be stopped meanwhile.
        while (waiting.length && this.#waiting === waiting) {
            const message = waiting.shift();

            if (message.settings) {
                this.#configuration = message.settings;
                // The protocol has no answer to this, but it is only by one that it is known to
                // have been taken in. A server answers even if only to say that it has none.
                await this.#request('workspace/didChangeConfiguration', { settings: message.settings }, true);
            }
            else {
                this.#write(message);
            }
        }

        if (this.#waiting === waiting) {
            this.#waiting = null;
        }
    }

    // Has the server's settings be those for a file, before it is told any more.
    #configureFor(path) {
        const settings = this.#configurationFor(path);
        const last = this.#waiting?.findLast((message) => message.settings)?.settings ?? this.#configuration;
        if (JSON.stringify(settings) === JSON.stringify(last)) return;

        if (this.#waiting) {
            this.#waiting.push({ settings });
        }
        else {
            this.#waiting = [{ settings }];
            this.#sendWaiting();
        }
    }

    #uriOf(path) {
        const { from, to } = this.#moved ?? {};

        return this.#kept.get(path) ?? uriOf(to && path.startsWith(`${to}/`) ? from + path.slice(to.length) : path);
    }

    #pathOf(uri) {
        const path = pathOf(uri);
        const { from, to } = this.#moved ?? {};

        return from && path?.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
    }

    open(path, language, version, text) {
        if (this.#lent.delete(path)) {
            this.#close(path);
        }

        const document = { version, text, saved: { version, text }, pushed: this.#built.get(path) ?? [], pulled: [] };
        this.#documents.set(path, document);
        if (this.keeps(path)) return;

        if (this.#isBuild(path)) {
            if (this.#built.has(path)) {
                this.#report(path, document, version);
            }

            return;
        }

        if (this.#isTried(path)) {
            this.#trials.start(path, version, text);
            return;
        }

        this.#configureFor(path);
        this.#notify('textDocument/didOpen', {
            textDocument: { uri: this.#uriOf(path), languageId: language, version, text },
        });
        this.pull(path);
    }

    // Gives the server a file that is not on disk, as if it were. Its problems are
    // not told of.
    provide(path, language, text) {
        this.#notify('textDocument/didOpen', {
            textDocument: { uri: uriOf(path), languageId: language, version: 1, text },
        });
    }

    // Gives the server files, as [{ path, language, text }], while `use` runs, which may
    // not be in the project that the open files are in. Gives what that does.
    async lend(files, use) {
        const lent = files.filter(({ path }) => !this.has(path));

        for (const { path, language, text } of lent) {
            if (!this.#lent.has(path)) {
                this.provide(path, language, text);
            }

            this.#lent.set(path, (this.#lent.get(path) ?? 0) + 1);
        }

        if (lent.length) {
            this.#settle();
        }

        try {
            return await use();
        }
        finally {
            for (const { path } of lent) {
                const others = this.#lent.get(path) - 1;

                if (others > 0) {
                    this.#lent.set(path, others);
                }
                // Otherwise the user has opened it.
                else if (this.#lent.delete(path)) {
                    this.#close(path);
                }
            }
        }
    }

    #close(path) {
        this.#notify('textDocument/didClose', { textDocument: { uri: this.#uriOf(path) } });
    }

    // Whether a file is one that findDefinitions made, which the server has its own
    // name for, and need not be told of.
    keeps(path) {
        return this.#kept.has(path);
    }

    // Whether a file is one that the server only says what is wrong in, and is not told is open.
    isApart(path) {
        return this.#isTried(path) || this.#isBuild(path);
    }

    // Whether it is settings that Trials has it look at.
    #isTried(path) {
        return this.#trials.isFor(path);
    }

    #isBuild(path) {
        return !!this.#builds?.names.includes(GLib.path_get_basename(path));
    }

    // What the server answers to a request that is not one of the protocol's own.
    request(method, params) {
        return this.#request(method, params);
    }

    has(path) {
        return this.#documents.has(path);
    }

    // The text of an open file as the server has it, or undefined if it is not
    // open.
    textOf(path) {
        return this.#documents.get(path)?.text;
    }

    // Whether the server can find usages, once it has started.
    async findsUsages() {
        return !!(await this.#capabilities).referencesProvider;
    }

    // Where what is at a place in an open file is used, in any file, as
    // [{ path, start, end }], with its declaration.
    async findUsages(path, place) {
        const found = await this.#find('textDocument/references', path, place, { context: { includeDeclaration: true } });

        return found.filter((location) => location.path !== null);
    }

    // Whether the server can find definitions, once it has started.
    async findsDefinitions() {
        return !!(await this.#capabilities).definitionProvider;
    }

    // Where what is at a place in an open file is defined, as findUsages gives it.
    // There can be more than one, such as where an interface is extended. If it is not
    // in a file, one is made to read.
    async findDefinitions(path, place) {
        const found = await this.#find('textDocument/definition', path, place);

        return (await Promise.all(found.map(async (location) => (
            this.#isSource(location.uri) ? { ...location, path: await this.#keep(location.uri) } : location
        )))).filter((location) => location.path !== null);
    }

    // Whether the server can tell of types, once it has started.
    async findsTypes() {
        return !!(await this.#capabilities).hoverProvider;
    }

    // The type of what is at a place in an open file, or how it is declared, as code.
    // Null if the server has none for it.
    async findType(path, place) {
        const result = await this.#ask('textDocument/hover', path, place);

        return typeIn(result?.contents);
    }

    #isSource(uri) {
        return !!this.#sources?.schemes.some((scheme) => uri.startsWith(`${scheme}:`));
    }

    // The path of a file with the text that the server has for a URI of its own, such
    // as jdt://contents/library.jar/package/Name.class?more, or null if it has none. If
    // it has the path of the library too, as jar:///in/library.jar!/package/Name.kt
    // does, that is left out.
    async #keep(uri) {
        const { request, read, directory } = this.#sources;
        const names = uri.replace(/\?.*/s, '').split('/').slice(3).map(decodeURIComponent);
        const library = names.findIndex((name) => name.endsWith('!'));

        if (library !== -1) {
            names.splice(0, library + 1, names[library].slice(0, -1));
        }

        // The server may have run what is in the project, so is not to say where to write.
        if (!names.length || names.some((name) => !name || name === '.' || name === '..' || /[/\0]/.test(name))) return null;

        const { result } = await this.#request(...request(uri));
        const { text, extension } = read(result ?? undefined);
        if (typeof text !== 'string') return null;

        const path = GLib.build_filenamev([directory, ...names]).replace(/\.class$/, `.${extension}`);
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
        GLib.file_set_contents(path, text);
        // Changing it would do nothing.
        GLib.chmod(path, 0o400);
        this.#kept.set(path, uri);

        return path;
    }

    // The places that the server answers with.
    async #find(method, path, place, params) {
        const result = await this.#ask(method, path, place, params);

        // One alone may not be in an array.
        return [result ?? []].flat()
            .map(locationOf)
            .map((location) => ({ ...location, path: this.#pathOf(location.uri) }));
    }

    // What the server answers of a place in an open file.
    async #ask(method, path, { line, column }, params = {}) {
        await this.#ready;
        await this.#settled;

        for (let tries = 0; ; tries++) {
            const { result, error } = await this.#request(method, {
                textDocument: { uri: this.#uriOf(path) },
                position: { line, character: column },
                ...params,
            });

            if ([SERVER_CANCELLED, CONTENT_MODIFIED].includes(error?.code) && tries < MAX_RETRIES) {
                await delay(RETRY_DELAY);
                continue;
            }

            if (error) {
                throw new Error(error.message);
            }

            return result;
        }
    }

    change(path, version, text) {
        const document = this.#documents.get(path);
        const range = this.#needsRange ? rangeOf(document.text) : undefined;
        Object.assign(document, { version, text });
        if (this.keeps(path) || this.#isBuild(path)) return;

        if (this.#isTried(path)) {
            this.#trials.start(path, version, text);
            return;
        }

        this.#configureFor(path);
        this.#notify('textDocument/didChange', {
            textDocument: { uri: this.#uriOf(path), version },
            contentChanges: [{ range, text }],
        });

        this.#settle();
        this.pull(path);
    }

    // Has what is asked next wait until the server has taken in what it was just told.
    #settle() {
        if (this.#late) {
            // It takes all but this in turn, and has an answer even though there is no
            // such thing.
            this.#settled = this.#request('lsc/settled', {});
        }
    }

    save(path) {
        if (this.#isBuild(path)) {
            this.#saveBuild(path);
            return;
        }

        if (this.keeps(path) || this.isApart(path)) return;

        this.#configureFor(path);
        this.#notify('textDocument/didSave', { textDocument: { uri: this.#uriOf(path) } });
        this.pull(path);
    }

    #saveBuild(path) {
        const document = this.#documents.get(path);
        const { version, text, saved } = document;
        document.saved = { version, text };

        if (text !== saved.text && this.#builds.forget) {
            this.#builds.forget();
            this.#notify(...this.#builds.changed(this.#uriOf(path)));
        }
    }

    // Asks for a file's problems, if the server does not give them unasked. They
    // can change with other files.
    async pull(path) {
        if (this.keeps(path) || this.isApart(path)) return;

        const document = this.#documents.get(path);
        const { version } = document;
        await this.#settled;

        for (let tries = 0; this.#pulls && this.running && document.version === version; tries++) {
            const { result, error } = await this.#request('textDocument/diagnostic',
                { textDocument: { uri: this.#uriOf(path) } });

            if (error?.code === SERVER_CANCELLED && tries < MAX_RETRIES) {
                await delay(RETRY_DELAY);
                continue;
            }

            if (result?.items && this.running && document.version === version) {
                document.pulled = result.items;
                this.#report(path, document, version);
            }

            return;
        }
    }

    #pullAll() {
        for (const path of this.#documents.keys()) {
            this.pull(path);
        }
    }

    // Has the server exit, and says no more. Resolves when it has done what it has to
    // before that.
    async stop() {
        if (!this.running) return;

        this.running = false;
        this.#waiting = null;
        this.#trials.clear();
        const process = this.#process;
        let exited = false;
        process.wait_async(null, () => { exited = true; });

        delay(EXIT_TIME).then(() => {
            if (!exited) {
                process.force_exit();
            }
        });

        const ready = this.#request('shutdown', undefined);
        this.#notify('exit', undefined);
        await Promise.race([ready, this.gone]);
    }

    #report(path, { pushed, pulled }, version) {
        this.#onProblems(path, version, [...pushed, ...pulled]
            .filter(({ severity = 1 }) => SEVERITIES[severity])
            .map(problemOf));
    }

    // The response, which has an `error` if the server has gone. `first` is for
    // what does not wait until it is ready.
    #request(method, params, first = false) {
        const id = ++this.#lastId;

        return new Promise((resolve) => {
            this.#requests.set(id, resolve);
            this.#send({ id, method, params }, first);
        });
    }

    #notify(method, params) {
        this.#send({ method, params });
    }

    #send(message, first = false) {
        if (this.#waiting && !first) {
            this.#waiting.push(message);
        }
        else {
            this.#write(message);
        }
    }

    // One at a time, as a stream allows. If the server is gone, reading from it
    // finds that out.
    #write(message) {
        const bytes = encodeMessage({ jsonrpc: '2.0', ...message });

        this.#writing = this.#writing
            .then(() => this.#process.get_stdin_pipe().write_all_async(bytes, GLib.PRIORITY_DEFAULT, null))
            .catch(() => { });
    }

    async #listen() {
        const stream = this.#process.get_stdout_pipe();
        const reader = new MessageReader();

        try {
            for (;;) {
                const chunk = (await stream.read_bytes_async(CHUNK, GLib.PRIORITY_DEFAULT, null)).toArray();
                if (!chunk.length) break;

                for (const message of reader.read(chunk)) {
                    this.#receive(message);
                }
            }
        }
        catch (e) {
            logError(e, 'Reading from a language server');
            this.#process.force_exit();
        }

        this.#gone();
    }

    // What the server last said no longer holds once it has gone.
    #gone() {
        const failed = this.running;
        this.running = false;

        for (const resolve of this.#requests.values()) {
            resolve({ error: { message: 'The language server has gone' } });
        }

        this.#requests.clear();
        this.#trials.clear();
        this.#hasGone();
        this.#setReady?.();

        if (failed) {
            for (const [path, { version }] of this.#documents) {
                this.#onProblems(path, version, []);
            }
        }
    }

    #receive(message) {
        if (message.method === undefined) {
            this.#requests.get(message.id)?.(message);
            this.#requests.delete(message.id);
        }
        else if (message.id !== undefined) {
            this.#answer(message);
        }
        else if (message.method === 'textDocument/publishDiagnostics' && this.running) {
            this.#take(message.params);
        }
        else {
            if (this.#isReady?.(message.method, message.params)) {
                this.#setReady();
            }

            this.#onNotification(message.method, message.params);
        }
    }

    #take({ uri, version, diagnostics }) {
        const made = this.#pathOf(uri);
        const tried = this.#trials.take(made);
        const path = tried?.path ?? made;
        const document = this.#documents.get(path);

        // What it says of the settings themselves is of when it last read them, and there may
        // be another trial since this one.
        if (this.#isTried(path) && tried?.version !== document?.version) return;

        if (this.#isBuild(path)) {
            const problems = this.#builds.known(diagnostics);
            this.#built.set(path, problems);

            if (document) {
                document.pushed = problems;
                this.#report(path, document, document.saved.version);
            }

            return;
        }

        // They can be of files that are not open, too.
        if (document) {
            document.pushed = diagnostics;
            this.#report(path, document, version ?? document.version);
        }
    }

    #answer({ id, method, params }) {
        const results = {
            'workspace/configuration': () => params.items.map(({ section }) => this.#configuration?.[section] ?? null),
            'workspace/workspaceFolders': () => [
                { uri: uriOf(this.#folder), name: GLib.path_get_basename(this.#folder) },
            ],
            'workspace/diagnostic/refresh': () => {
                this.#pullAll();
                return null;
            },
            'client/registerCapability': () => null,
            'client/unregisterCapability': () => null,
            'window/workDoneProgress/create': () => null,
            'window/showMessageRequest': () => null,
        };

        this.#write(Object.hasOwn(results, method)
            ? { id, result: results[method]() }
            : { id, error: { code: METHOD_NOT_FOUND, message: `No such method: ${method}` } });
    }
}
