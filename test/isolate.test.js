import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { outputOf } from '../src/launcher/find-server.js';
import { enclosing, isolate, keptIn } from '../src/launcher/isolate.js';
import { removeTree } from './remove-tree.js';

describe('an isolated program', () => {
    let home;

    const write = (name) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(`${home}/${name}`), 0o700);
        GLib.file_set_contents(`${home}/${name}`, 'text');
    };

    // What a shell prints, or null if it fails or there is no sandbox.
    const run = (script, reads = [], options = {}) => outputOf(isolate(['sh', '-c', script], reads, { home, ...options }));

    beforeEach(() => {
        // Not in /tmp, which it has one of its own of.
        // Not in /tmp, as it has one of its own.
        home = `/var/tmp/lsc-test-${GLib.uuid_string_random()}`;
        GLib.mkdir_with_parents(home, 0o700);
        write('code/a');
        write('.ssh/key');
        write('.netrc');
        write('.cache/code/a');
    });

    afterEach(() => removeTree(Gio.File.new_for_path(home)));

    it('reads files, but not what is hidden in the home, unless it is to', async () => {
        if (await run('true') === null) {
            pending('there is no Bubblewrap, or it may not be used');
            return;
        }

        expect(await run(`cat ${home}/code/a`)).toBe('text');
        expect(await run(`cat ${home}/.ssh/key`)).toBe(null);
        expect(await run(`cat ${home}/.netrc`)).not.toBe('text');
        expect(await run(`cat ${home}/.cache/code/a`)).toBe(null);
        expect(await run(`cat ${home}/.cache/code/a`, [`${home}/.cache/code`])).toBe('text');
    });

    it('is not shown what links in the home lead to, wherever they do', async () => {
        if (await run('true') === null) {
            pending('there is no Bubblewrap, or it may not be used');
            return;
        }

        const link = (name, target) => Gio.File.new_for_path(`${home}/${name}`).make_symbolic_link(target, null);
        write('dotfiles/config/a');
        write('dotfiles/config/mine/a');
        write('dotfiles/netrc');
        link('.config', 'dotfiles/config');
        link('.pgpass', `${home}/dotfiles/netrc`);
        link('.gone', 'nowhere');
        link('.loop', '.loop');
        link('.home', '.');
        link('.usr', '/usr');
        link('.history', '/dev/null');

        expect(await run(`cat ${home}/code/a`)).toBe('text');
        expect(await run(`cat ${home}/.config/a`)).toBe(null);
        expect(await run(`cat ${home}/dotfiles/config/a`)).toBe(null);
        expect(await run(`cat ${home}/dotfiles/netrc`)).not.toBe('text');
        expect(await run(`cat ${home}/.config/mine/a`, [], { sees: ['.config/mine'] })).toBe('text');
        expect(await run(`cat ${home}/.config/mine/a`, [`${home}/.config/mine`])).toBe('text');
        link('code/link', '../dotfiles/config/mine');
        expect(await run(`cat ${home}/code/link/a`, [`${home}/code/link`])).toBe('text');
    });

    it('changes nothing, and has no network or sockets', async () => {
        if (await run('true') === null) {
            pending('there is no Bubblewrap, or it may not be used');
            return;
        }

        expect(await run(`echo b > ${home}/code/a`, [`${home}/code`])).toBe(null);
        expect(await run('tail -n +3 /proc/net/dev | grep -v lo:')).toBe(null);
        expect(await run('ls /run/user')).toBe(null);
    });

    it('can see some of what is hidden in the home, and have a directory to write in', async () => {
        if (await run('true') === null) {
            pending('there is no Bubblewrap, or it may not be used');
            return;
        }

        write('.config/other');
        write('.config/mine/a');
        const options = { sees: ['.config/mine', '.config/gone'], writes: ['.cache/made/b'] };
        expect(await run(`cat ${home}/.config/mine/a`, [], options)).toBe('text');
        expect(await run(`echo b > ${home}/.config/mine/a`, [], options)).toBe(null);
        expect(await run(`cat ${home}/.config/other`, [], options)).toBe(null);
        expect(await run(`echo b > ${home}/.cache/made/b/c`, [], options)).toBe('');
        expect(GLib.file_test(`${home}/.cache/made/b/c`, GLib.FileTest.EXISTS)).toBe(true);
        expect(await run(`echo b > ${home}/.cache/made/c`, [], options)).toBe('');
        expect(GLib.file_test(`${home}/.cache/made/c`, GLib.FileTest.EXISTS)).toBe(false);
    });

    it('can have the network, and no more than that', async () => {
        if (await run('true') === null) {
            pending('there is no Bubblewrap, or it may not be used');
            return;
        }

        const namespace = 'readlink /proc/self/ns/net';
        const own = await outputOf(['sh', '-c', namespace]);
        expect(await run(namespace)).not.toBe(own);
        expect(await run(namespace, [], { network: true })).toBe(own);
        expect(await run(`echo b > ${home}/code/a`, [], { network: true })).toBe(null);
        expect(await run(`cat ${home}/.ssh/key`, [], { network: true })).toBe(null);
        expect(await run('ls /run/user', [], { network: true })).toBe(null);
    });

    it('keeps things in a project, but not where a link in it leads', async () => {
        const keeps = { beside: ['db', 'build/db'], at: '.cache/mine' };
        const kept = (folder) => keptIn(`${home}/${folder}`, keeps, home);
        write('code/.git/a');
        write('code/src/a');
        expect(kept('code/src')).toEqual([]);
        write('db');
        expect(kept('code/src')).toEqual([]);
        write('code/build/db');
        expect(kept('code/src')).toEqual([`${home}/code/.cache/mine`]);
        Gio.File.new_for_path(`${home}/code/.cache`).make_symbolic_link('../.ssh', null);
        expect(kept('code')).toEqual([]);

        if (await run('true') !== null) {
            write('code/src/db');
            const options = { writes: kept('code/src') };
            expect(await run(`echo b > ${home}/code/src/.cache/mine/a`, [`${home}/code`], options)).toBe('');
            expect(await run(`echo b > ${home}/code/src/a`, [`${home}/code`], options)).toBe(null);
        }
    });

    it('is shown all of the repository or package that a folder is in', () => {
        write('code/package.json');
        write('code/packages/a/package.json');
        write('code/packages/a/src/b');
        expect(enclosing(`${home}/code/packages/a/src`, home)).toBe(`${home}/code`);
        expect(enclosing(`${home}/.cache/code`, home)).toBe(`${home}/.cache/code`);
        write('package.json');
        expect(enclosing(`${home}/code/packages`, home)).toBe(`${home}/code`);
    });
});
