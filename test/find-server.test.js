import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { bundledCommand, hostPath } from '../src/launcher/find-server.js';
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
