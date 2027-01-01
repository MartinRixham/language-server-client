import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { FolderWatcher } from '../src/launcher/watch.js';
import { removeTree } from './remove-tree.js';

// How long to wait to be sure that there is nothing to tell of, in milliseconds.
const QUIET = 400;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

describe('watching a folder', () => {
    let directory;
    let watcher;

    // The names of all that the watcher has told of since the last time.
    let told;

    const at = (name) => GLib.build_filenamev([directory, name]);

    const write = (name, text = '') => {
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

    // All that it tells of until it has been quiet for a while.
    const changes = async () => {
        await delay(QUIET);
        const found = [...told].sort();
        told.clear();

        return found;
    };

    beforeEach(async () => {
        directory = GLib.dir_make_tmp('lsc-test-XXXXXX');
        write('.gitignore', 'ignored\n');
        write('src/deep/file');
        write('ignored/file');
        git('init', '-q');
        git('add', '.');
        git('commit', '-qm', 'First');

        told = new Set();
        watcher = new FolderWatcher();
        await watcher.watchFolder(directory);

        const current = watcher;
        (async () => {
            while (current === watcher) {
                for (const path of await current.nextChanges()) {
                    told.add(path.slice(directory.length + 1));
                }
            }
        })();
    });

    afterEach(() => {
        watcher.stop();
        watcher = null;
        removeTree(Gio.File.new_for_path(directory));
    });

    it('tells of a file deep inside', async () => {
        write('src/deep/file', 'changed');
        expect(await changes()).toContain('src/deep/file');
    });

    it('tells of nothing in a directory that Git ignores, until it is asked to', async () => {
        write('ignored/file', 'changed');
        expect(await changes()).toEqual([]);

        watcher.watchDirectory(at('ignored'));
        write('ignored/file', 'again');
        expect(await changes()).toContain('ignored/file');
    });

    it('does not watch a directory outside the folder', async () => {
        const outside = GLib.dir_make_tmp('lsc-test-XXXXXX');
        watcher.watchDirectory(outside);
        GLib.file_set_contents(`${outside}/file`, '');
        expect(await changes()).toEqual([]);
        removeTree(Gio.File.new_for_path(outside));
    });

    it('watches new directories, and those inside them', async () => {
        write('new/deep/file');
        expect(await changes()).toContain('new');
        write('new/deep/file', 'changed');
        expect(await changes()).toContain('new/deep/file');
    });

    it('tells of what is in a directory that has moved by its new path', async () => {
        GLib.rename(at('src'), at('lib'));
        expect(await changes()).toEqual(['lib', 'src']);
        write('lib/deep/file', 'changed');
        const found = await changes();
        expect(found).toContain('lib/deep/file');
        expect(found.filter((name) => name.startsWith('src'))).toEqual([]);
    });

    it('tells of staging and committing', async () => {
        write('src/deep/file', 'changed');
        await changes();
        git('add', '.');
        expect(await changes()).toContain('.git/index');
        git('commit', '-qm', 'Second');
        expect(await changes()).toContain('.git/logs/HEAD');
    });

    it('tells of a repository made later', async () => {
        removeTree(Gio.File.new_for_path(at('.git')));
        await changes();
        git('init', '-q');
        await changes();
        git('add', '.');
        expect(await changes()).toContain('.git/index');
    });

    it('tells of nothing in the folder before once another is open', async () => {
        const other = GLib.dir_make_tmp('lsc-test-XXXXXX');
        await watcher.watchFolder(other);
        write('src/deep/file', 'changed');
        expect(await changes()).toEqual([]);
        removeTree(Gio.File.new_for_path(other));
    });

    it('watches no more directories than it may', async () => {
        watcher.stop();
        const limited = new FolderWatcher(1);
        await limited.watchFolder(directory);
        let found = null;
        limited.nextChanges().then((paths) => { found = paths; });
        write('src/deep/file', 'changed');
        await delay(QUIET);
        expect(found).toBe(null);
        write('top');
        await delay(QUIET);
        expect(found).toContain(at('top'));
        limited.stop();
    });
});
