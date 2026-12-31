import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { gitApi, parseStatus } from '../src/launcher/git.js';
import { removeTree } from './remove-tree.js';

it('names each status that git gives', () => {
    const expected = {
        ' M': 'modified', MM: 'modified', AM: 'modified', ' T': 'modified', ' A': 'modified',
        'M ': 'staged', 'T ': 'staged', 'D ': 'staged', 'A ': 'added',
        ' D': 'deleted', MD: 'deleted', AD: 'deleted',
        UU: 'conflicted', AA: 'conflicted', DD: 'conflicted', DU: 'conflicted',
        '??': 'untracked', '!!': 'ignored',
    };

    for (const [letters, status] of Object.entries(expected)) {
        expect(parseStatus(`${letters} a b\0`, '/p', '')).toEqual([{ path: '/p/a b', status }]);
    }
});

it('gives the folder the status of a directory it is in', () => {
    expect(parseStatus('?? a/\0', '/p/a/b', 'a/b/')).toEqual([{ path: '/p/a/b', status: 'untracked' }]);
});

describe('git status', () => {
    let directory;
    const { gitStatus } = gitApi();
    const at = (name) => GLib.build_filenamev([directory, name]);

    const write = (name, text) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(at(name)), 0o700);
        GLib.file_set_contents(at(name), text);
    };

    const git = (...args) => {
        const process = Gio.Subprocess.new(
            ['git', '-C', directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
                '-c', 'commit.gpgsign=false', ...args],
            Gio.SubprocessFlags.STDOUT_SILENCE);
        process.wait_check(null);
    };

    const statuses = async (folder) => Object.fromEntries(
        (await gitStatus(folder)).map(({ path, status }) => [path.slice(directory.length + 1), status]));

    beforeEach(() => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
    });

    afterEach(() => removeTree(Gio.File.new_for_path(directory)));

    it('finds what has changed, in a folder below the top too', async () => {
        write('.gitignore', '*.o\n');
        write('top', '1');
        for (const name of ['src/changed', 'src/gone', 'src/moved', 'src/same']) write(name, name);
        git('init', '-q');
        git('add', '.');
        git('commit', '-qm', 'First');

        write('top', '22');
        write('src/changed', 'more than before');
        git('rm', '-q', 'src/gone');
        git('mv', 'src/moved', 'src/grüße ñ');
        write('src/new/file', '');
        write('src/x.o', '');

        const src = {
            'src/changed': 'modified',
            'src/gone': 'staged',
            'src/moved': 'staged',
            'src/grüße ñ': 'added',
            'src/new': 'untracked',
            'src/x.o': 'ignored',
        };
        expect(await statuses(directory)).toEqual({ top: 'modified', ...src });
        expect(await statuses(at('src'))).toEqual(src);
        expect(await statuses(at('src/new'))).toEqual({ 'src/new': 'untracked' });
    });

    it('tells a staged change from one that is not', async () => {
        write('file', '1');
        git('init', '-q');
        git('add', '.');
        git('commit', '-qm', 'First');

        write('file', '22');
        expect(await statuses(directory)).toEqual({ file: 'modified' });
        git('add', 'file');
        expect(await statuses(directory)).toEqual({ file: 'staged' });
        write('file', '333');
        expect(await statuses(directory)).toEqual({ file: 'modified' });
    });

    it('is empty for a folder that is not in a repository', async () => {
        expect(await gitStatus(directory)).toEqual([]);
    });

    it('does not run a program that the repository names', async () => {
        git('init', '-q');
        git('config', 'core.fsmonitor', `touch '${at('ran')}'; false`);
        await gitStatus(directory);
        expect(GLib.file_test(at('ran'), GLib.FileTest.EXISTS)).toBe(false);
    });
});
