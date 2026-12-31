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
    const { gitStatus, gitRevert, gitVersions } = gitApi();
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

    it('looks at only the files it is given', async () => {
        for (const name of ['src/[a]', 'src/a', 'src/same']) write(name, '1');
        git('init', '-q');
        git('add', '.');
        git('commit', '-qm', 'First');
        write('src/[a]', '22');
        write('src/a', '22');
        write('src/new/file', '');

        const given = async (...names) => (await gitStatus(at('src'), names.map(at)))
            .map(({ path, status }) => [path.slice(directory.length + 1), status]);
        expect(await given('src/[a]')).toEqual([['src/[a]', 'modified']]);
        expect(await given('src/a', 'src/new/file')).toEqual([['src/a', 'modified'], ['src/new/file', 'untracked']]);
        expect(await given('src/same')).toEqual([]);
    });

    describe('versions', () => {
        beforeEach(() => {
            write('.gitignore', '*.o\n');
            write('src/[a] ñ', 'committed\n');
            git('init', '-q');
            git('add', '.');
            git('commit', '-qm', 'First');
        });

        it('gives what is committed and what is staged', async () => {
            write('src/[a] ñ', 'staged\n');
            git('add', '.');
            write('src/[a] ñ', 'changed\n');
            expect(await gitVersions(at('src/[a] ñ')))
                .toEqual({ head: 'committed\n', index: 'staged\n', conflicted: false });
        });

        it('keeps up with what is staged and committed since', async () => {
            const name = 'src/[a] ñ';
            await gitVersions(at(name));
            write(name, 'second\n');
            git('add', '.');
            expect(await gitVersions(at(name))).toEqual({ head: 'committed\n', index: 'second\n', conflicted: false });
            git('commit', '-qm', 'Second');
            expect(await gitVersions(at(name))).toEqual({ head: 'second\n', index: 'second\n', conflicted: false });
        });

        it('gives null for what is not there', async () => {
            write('added', 'new');
            git('add', 'added');
            write('new/untracked', 'new');
            expect(await gitVersions(at('added'))).toEqual({ head: null, index: 'new', conflicted: false });
            expect(await gitVersions(at('new/untracked'))).toEqual({ head: null, index: null, conflicted: false });
        });

        it('has nothing for an ignored file, or a link', async () => {
            write('a.o', '');
            Gio.File.new_for_path(at('link')).make_symbolic_link('src/[a] ñ', null);
            git('add', 'link');
            expect(await gitVersions(at('a.o'))).toBe(null);
            expect(await gitVersions(at('link'))).toBe(null);
        });

        it('compares a file in conflict with what is committed', async () => {
            git('checkout', '-qb', 'other');
            write('src/[a] ñ', 'theirs\n');
            git('commit', '-qam', 'Theirs');
            git('checkout', '-q', '-');
            write('src/[a] ñ', 'ours\n');
            git('commit', '-qam', 'Ours');
            expect(() => git('merge', '-q', 'other')).toThrow();
            expect(await gitVersions(at('src/[a] ñ'))).toEqual({ head: 'ours\n', index: 'ours\n', conflicted: true });
        });
    });

    describe('revert', () => {
        const read = (name) => new TextDecoder().decode(GLib.file_get_contents(at(name))[1]);

        beforeEach(() => {
            for (const name of ['top', 'src/a', 'src/b', 'src/gone', 'src/[ab]']) write(name, 'committed');
            git('init', '-q');
            git('add', '.');
            git('commit', '-qm', 'First');
        });

        it('puts back one file, staged or not, and no other', async () => {
            write('src/[ab]', 'staged');
            write('src/a', 'changed');
            git('add', '.');
            write('src/[ab]', 'changed again');
            await gitRevert(at('src/[ab]'));

            expect(read('src/[ab]')).toBe('committed');
            expect(await statuses(directory)).toEqual({ 'src/a': 'staged' });
        });

        it('puts back all in a directory, but keeps new files', async () => {
            write('top', 'changed');
            write('src/a', 'changed');
            git('rm', '-q', 'src/gone');
            GLib.unlink(at('src/b'));
            write('src/added', 'new');
            git('add', 'src/added');
            write('src/untracked', 'new');
            await gitRevert(at('src'));

            expect(['src/a', 'src/b', 'src/gone'].map(read)).toEqual(['committed', 'committed', 'committed']);
            expect(['src/added', 'src/untracked'].map(read)).toEqual(['new', 'new']);
            expect(await statuses(directory)).toEqual({
                top: 'modified', 'src/added': 'untracked', 'src/untracked': 'untracked',
            });
        });

        it('only unstages a new file, or a directory of them', async () => {
            write('added', 'new');
            write('new/added', 'new');
            git('add', '.');
            await gitRevert(at('added'));
            await gitRevert(at('new'));

            expect([read('added'), read('new/added')]).toEqual(['new', 'new']);
            expect(await statuses(directory)).toEqual({ added: 'untracked', new: 'untracked' });
        });

        it('settles a conflict with what was committed', async () => {
            git('checkout', '-qb', 'other');
            write('top', 'theirs');
            git('commit', '-qam', 'Theirs');
            git('checkout', '-q', '-');
            write('top', 'ours, longer');
            git('commit', '-qam', 'Ours');
            expect(() => git('merge', '-q', 'other')).toThrow();
            expect(await statuses(directory)).toEqual({ top: 'conflicted' });

            await gitRevert(at('top'));
            expect(read('top')).toBe('ours, longer');
            expect(await statuses(directory)).toEqual({});
        });

        it('says why it failed', async () => {
            await expectAsync(gitRevert(at('missing'))).toBeRejectedWithError(/missing/);
        });
    });

    it('is empty for a folder that is not in a repository', async () => {
        expect(await gitStatus(directory)).toEqual([]);
        write('file', '');
        expect(await gitVersions(at('file'))).toBe(null);
    });

    it('does not run a program that the repository names', async () => {
        git('init', '-q');
        git('config', 'core.fsmonitor', `touch '${at('ran')}'; false`);
        await gitStatus(directory);
        expect(GLib.file_test(at('ran'), GLib.FileTest.EXISTS)).toBe(false);
    });
});
