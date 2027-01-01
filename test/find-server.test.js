import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { answers, bundledCommand, findServer, hostPath } from '../src/launcher/find-server.js';
import { removeTree } from './remove-tree.js';

describe('the servers that come with the app', () => {
    let directory;

    const write = (name, mode) => {
        const path = GLib.build_filenamev([directory, name]);
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
        GLib.file_set_contents(path, '');
        GLib.chmod(path, mode);
    };

    const command = (server, place) => bundledCommand(server, directory, 'cpu', place);

    beforeEach(() => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
    });

    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    it('are programs for this processor', () => {
        const server = { command: ['x', '--stdio'], bundled: 'x-{arch}/x' };
        expect(command(server)).toBe(null);
        write('x-cpu/x', 0o600);
        expect(command(server)).toBe(null);
        write('x-cpu/x', 0o700);
        expect(command(server)).toEqual([`${directory}/x-cpu/x`, '--stdio']);
    });

    it('are scripts for Node, if that is there too', () => {
        const server = { command: ['x', 'start'], bundled: 'x/x.js' };
        write('x/x.js', 0o600);
        expect(command(server)).toBe(null);
        write('node-cpu/bin/node', 0o700);
        expect(command(server)).toEqual([`${directory}/node-cpu/bin/node`, `${directory}/x/x.js`, 'start']);
        write('libatomic-cpu/libatomic.so.1', 0o700);
        expect(command(server)).toEqual(['env', `LD_LIBRARY_PATH=${directory}/libatomic-cpu`,
            `${directory}/node-cpu/bin/node`, `${directory}/x/x.js`, 'start']);
    });

    it('are told of their tools, and all by where they are to the host', () => {
        const server = { command: ['x'], bundled: 'x', tools: { TOOL: 'tool-{arch}', GONE: 'gone' } };
        write('x', 0o700);
        write('tool-cpu', 0o700);
        expect(command(server, (path) => path.replace(directory, '/host')))
            .toEqual(['env', 'TOOL=/host/tool-cpu', '/host/x']);
    });

    it('can be kept from running any other program', () => {
        write('x', 0o700);
        expect(command({ command: ['x', '--stdio'], bundled: 'x', confined: true }, (path) => path.replace(directory, '/host')))
            .toEqual(['setpriv', '--landlock-access', 'fs:execute', '--landlock-rule', 'path-beneath:execute:/host/x',
                '/host/x', '--stdio']);
    });

    it('may not be there', () => {
        expect(command({ command: ['x'] })).toBe(null);
    });

    it('are found on the host by what Flatpak says', () => {
        const info = `${directory}/info`;
        GLib.file_set_contents(info, '[Instance]\napp-path=/var/$&/files\n');
        expect(hostPath('/app/share/app/x', info)).toBe('/var/$&/files/share/app/x');
        expect(hostPath('/home/app/x', info)).toBe('/home/app/x');
    });
});

describe('the user’s own server', () => {
    const FAKE = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('fake-language-server.js').get_path();
    const script = `exec gjs -m "${FAKE}" push`;
    const original = GLib.getenv('PATH');
    let directory;

    const install = (text) => {
        GLib.file_set_contents(`${directory}/lsc-fake`, `#!/bin/sh\n${text}\n`);
        GLib.chmod(`${directory}/lsc-fake`, 0o700);
    };

    beforeEach(() => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
        GLib.setenv('PATH', `${directory}:${original}`, true);
    });

    afterEach(() => {
        GLib.setenv('PATH', original, true);
        removeTree(Gio.File.new_for_path(directory));
    });

    it('is one only if it answers as one', async () => {
        install(script);
        expect(await answers([`${directory}/lsc-fake`])).toBe(true);
        install('echo "Unknown option --lsp"');
        expect(await answers([`${directory}/lsc-fake`])).toBe(false);
        install('exit 1');
        expect(await answers([`${directory}/lsc-fake`])).toBe(false);
        expect(await answers([`${directory}/gone`])).toBe(false);
    });

    it('is used before any is downloaded, if it works', async () => {
        const server = { command: ['lsc-fake', '--stdio'], bundled: 'none/lsc-fake' };
        const get = jasmine.createSpy('get').and.resolveTo(false);
        install(script);
        expect(await findServer(server, directory, get)).toEqual([`${directory}/lsc-fake`, '--stdio']);
        expect(get).not.toHaveBeenCalled();

        install('exit 1');
        expect(await findServer(server, directory, get)).toBe(null);
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('is not tried if there is no other to be had', async () => {
        install('exit 1');
        expect(await findServer({ command: ['lsc-fake'] }, directory)).toEqual([`${directory}/lsc-fake`]);
    });
});
