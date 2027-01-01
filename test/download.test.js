import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';

import { Downloader, downloadConsent } from '../src/launcher/download.js';
import { outputOf } from '../src/launcher/process.js';
import { removeTree } from './remove-tree.js';

const read = (path) => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

const exists = (path) => GLib.file_test(path, GLib.FileTest.EXISTS);

describe('downloading a server', () => {
    const SERVER = { name: 'Fake', command: ['tsc'], downloaded: 'typescript-{arch}/lib/tsc' };

    let directory;
    let arch;
    let site;
    let requests;
    let told;
    let agrees;
    let user;
    let downloader;
    let metered;

    // Has the site give an archive with the files in it, and a wrap say so.
    async function publish(name, files, hash = null) {
        const from = `${directory}/from-${name}`;

        for (const [file, text] of Object.entries(files)) {
            GLib.mkdir_with_parents(GLib.path_get_dirname(`${from}/${file}`), 0o700);
            GLib.file_set_contents(`${from}/${file}`, text);
        }

        const archive = `${directory}/site/${name}.tar.gz`;
        await outputOf(['tar', '-czf', archive, '-C', from, '.']);
        const sum = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, GLib.file_get_contents(archive)[1]);
        GLib.file_set_contents(`${directory}/wraps/${name}.wrap`, `[wrap-file]
source_url = ${site.get_uris()[0].to_string()}${name}.tar.gz
source_filename = ${name}.tar.gz
source_hash = ${hash ?? sum}
`);
    }

    const typescript = () => `typescript-${arch}`;

    beforeEach(async () => {
        arch = await outputOf(['uname', '-m']);
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
        GLib.mkdir_with_parents(`${directory}/site`, 0o700);
        GLib.mkdir_with_parents(`${directory}/wraps`, 0o700);
        requests = [];
        told = [];
        agrees = jasmine.createSpy('agrees').and.resolveTo(true);
        user = { agrees, tell: (text) => told.push(text) };

        site = new Soup.Server({});
        site.add_handler('/', (server, message, path) => {
            requests.push(path);

            if (exists(`${directory}/site${path}`)) {
                message.set_status(200, null);
                message.set_response('application/gzip', Soup.MemoryUse.COPY,
                    GLib.file_get_contents(`${directory}/site${path}`)[1]);
            }
            else {
                message.set_status(404, null);
            }
        });
        site.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
        metered = false;
        downloader = new Downloader(`${directory}/servers`, `${directory}/wraps`, () => metered);
    });

    afterEach(() => {
        site.disconnect();
        removeTree(Gio.File.new_for_path(directory));
    });

    it('puts it where the app looks, ready to run, once the user agrees', async () => {
        await publish(typescript(), { 'package/lib/tsc': 'one' });
        expect(await downloader.get(SERVER)).toBe(false);
        expect(requests).toEqual([]);

        expect(await downloader.get(SERVER, user)).toBe(true);
        const program = `${directory}/servers/${typescript()}/lib/tsc`;
        expect(read(program)).toBe('one');
        expect(GLib.file_test(program, GLib.FileTest.IS_EXECUTABLE)).toBe(true);
        expect(told).toEqual(['Downloading Fake, to understand the code…', 'Fake is ready']);
        expect(exists(`${directory}/servers/.${typescript()}`)).toBe(false);

        // It is there now.
        expect(await downloader.get(SERVER)).toBe(true);
        expect(await downloader.get(SERVER, user)).toBe(true);
        expect(requests.length).toBe(1);
        expect(agrees).toHaveBeenCalledTimes(1);
    });

    it('replaces one of another version', async () => {
        await publish(typescript(), { 'package/lib/tsc': 'one', 'package/old': '' });
        await downloader.get(SERVER, user);
        GLib.unlink(`${directory}/from-${typescript()}/package/old`);
        await publish(typescript(), { 'package/lib/tsc': 'two' });
        expect(await downloader.get(SERVER)).toBe(false);
        expect(await downloader.get(SERVER, user)).toBe(true);
        expect(read(`${directory}/servers/${typescript()}/lib/tsc`)).toBe('two');
        expect(exists(`${directory}/servers/${typescript()}/old`)).toBe(false);
    });

    it('does nothing if the user does not agree, or the connection is metered', async () => {
        await publish(typescript(), { 'package/lib/tsc': 'one' });
        agrees.and.resolveTo(false);
        expect(await downloader.get(SERVER, user)).toBe(false);
        expect(told).toEqual([]);

        metered = true;
        expect(await downloader.get(SERVER, user)).toBe(false);
        expect(told).toEqual(['Fake has not been downloaded, as this connection is metered']);
        expect(requests).toEqual([]);
    });

    it('keeps nothing that is not what it should be, or not there', async () => {
        spyOn(globalThis, 'logError');
        await publish(typescript(), { 'package/lib/tsc': 'one' }, 'another');
        expect(await downloader.get(SERVER, user)).toBe(false);
        expect(told.at(-1)).toBe('Fake could not be downloaded');
        expect(exists(`${directory}/servers/${typescript()}`)).toBe(false);

        GLib.unlink(`${directory}/site/${typescript()}.tar.gz`);
        expect(await downloader.get(SERVER, user)).toBe(false);
        expect(exists(`${directory}/servers/.${typescript()}`)).toBe(false);
    });

    it('gets what it runs on too, but only once if others need it', async () => {
        await publish('vscode-css', { 'extension/server/dist/node/css.js': '' });
        await publish('vscode-json', { 'extension/server/dist/node/json.js': '' });
        await publish(`node-${arch}`, { 'node-v1/bin/node': '' });
        await publish(`libatomic-${arch}`, { 'lib/libatomic.so.1': 'atomic', 'lib/libgcc_s.so.1': '' });

        expect(await Promise.all(['css', 'json'].map((name) => downloader.get({
            name, command: [name], downloaded: `vscode-${name}/${name}.js`,
        }, user)))).toEqual([true, true]);
        expect(requests.length).toBe(4);
        expect(exists(`${directory}/servers/node-${arch}/bin/node`)).toBe(true);
        expect(read(`${directory}/servers/libatomic-${arch}/libatomic.so.1`)).toBe('atomic');
        expect(exists(`${directory}/servers/libatomic-${arch}/libgcc_s.so.1`)).toBe(false);
    });

    it('cannot be done if there is none for this processor, or none at all', async () => {
        expect(await downloader.get(SERVER, user)).toBe(false);
        expect(await downloader.get({ command: ['gopls'] }, user)).toBe(false);
        expect(agrees).not.toHaveBeenCalled();
    });
});

it('agreeing to download servers is remembered', () => {
    const state = GLib.dir_make_tmp('lsc-test-XXXXXX');

    try {
        expect(downloadConsent('id', state).isGiven()).toBe(false);
        downloadConsent('id', state).give();
        expect(downloadConsent('id', state).isGiven()).toBe(true);
    }
    finally {
        removeTree(Gio.File.new_for_path(state));
    }
});
