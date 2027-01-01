import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { outputOf } from '../src/launcher/find-server.js';
import { enclosing, isolate } from '../src/launcher/isolate.js';
import { removeTree } from './remove-tree.js';

describe('an isolated program', () => {
    let home;

    const write = (name) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(`${home}/${name}`), 0o700);
        GLib.file_set_contents(`${home}/${name}`, 'text');
    };

    // What a shell prints, or null if it fails or there is no sandbox.
    const run = (script, reads = []) => outputOf(isolate(['sh', '-c', script], reads, home));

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

    it('changes nothing, and has no network or sockets', async () => {
        if (await run('true') === null) {
            pending('there is no Bubblewrap, or it may not be used');
            return;
        }

        expect(await run(`echo b > ${home}/code/a`, [`${home}/code`])).toBe(null);
        expect(await run('tail -n +3 /proc/net/dev | grep -v lo:')).toBe(null);
        expect(await run('ls /run/user')).toBe(null);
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
