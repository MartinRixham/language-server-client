import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_async');

// Both sides of a merge changed these, in one way or another.
const CONFLICTS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

// What to call the two letters git gives a file: its state in the index, and
// then in the working tree.
function statusOf(letters) {
    if (letters === '??') return 'untracked';
    if (letters === '!!') return 'ignored';
    if (CONFLICTS.has(letters)) return 'conflicted';

    // Nothing is left to stage.
    if (letters[1] === ' ') return letters[0] === 'A' ? 'added' : 'staged';

    return letters[1] === 'D' ? 'deleted' : 'modified';
}

// [{ path, status }], from what `git status --porcelain -z` prints. Its paths
// start from the top of the repository, where `prefix` leads to `folder`.
export function parseStatus(output, folder, prefix) {
    return output.split('\0').filter((line) => line).map((line) => {
        const name = line.slice(3);

        // A directory's name ends in a slash. One without the prefix is
        // the folder itself, or has it inside.
        const inside = name.startsWith(prefix) ? name.slice(prefix.length).replace(/\/$/, '') : '';

        return {
            path: inside ? GLib.build_filenamev([folder, inside]) : folder,
            status: statusOf(line.slice(0, 2)),
        };
    });
}

async function runGit(git, folder, ...args) {
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
    });

    // Flatpak gives the app a configuration directory of its own, but the
    // user's settings for Git, such as what to ignore, are in the host's.
    if (GLib.getenv('FLATPAK_ID')) {
        const config = GLib.getenv('HOST_XDG_CONFIG_HOME') ?? GLib.build_filenamev([GLib.get_home_dir(), '.config']);
        launcher.setenv('XDG_CONFIG_HOME', config, true);
    }

    // Without optional locks it cannot get in the way of the user's own git
    // commands. A repository can name any program as its fsmonitor, which
    // opening a folder should not run.
    const process = launcher.spawnv(
        [git, '-C', folder, '--no-optional-locks', '-c', 'core.fsmonitor=false', ...args]);
    const [stdout, stderr] = await process.communicate_async(null, null);
    const text = (bytes) => new TextDecoder().decode(bytes.toArray());

    return { ok: process.get_successful(), output: text(stdout), error: text(stderr).trim() };
}

export function gitApi() {
    return {
        // [{ path, status }] for what is not as it was last committed in a
        // folder, which need not be the top of its repository. The status is
        // 'added' for a new file or 'staged' for any other change if all of it
        // is in the index, and otherwise 'modified', 'deleted', 'conflicted',
        // 'untracked' or 'ignored'. The last two can be of a directory, for all
        // inside it.
        // Empty if the folder is not in a repository, or there is no git.
        async gitStatus(folder) {
            const git = GLib.find_program_in_path('git');
            if (!git) return [];

            const prefix = await runGit(git, folder, 'rev-parse', '--show-prefix');
            if (!prefix.ok) return [];

            const status = await runGit(git, folder, 'status', '--porcelain', '-z',
                '--no-renames', '--untracked-files=normal', '--ignored', '--', '.');

            if (!status.ok) {
                throw new Error(status.error);
            }

            return parseStatus(status.output, folder, prefix.output.replace(/\n$/, ''));
        },

        // Puts a file, or all in a directory, back to how it was last committed,
        // in the index and the working tree. Files that are not in that commit
        // are only taken out of the index, as git could not bring them back.
        async gitRevert(path) {
            const git = GLib.find_program_in_path('git');

            if (!git) {
                throw new Error('Git is not installed');
            }

            const run = async (...args) => {
                // A name can have characters that mean something in a pathspec.
                const result = await runGit(git, GLib.path_get_dirname(path),
                    '--literal-pathspecs', ...args, '--', GLib.path_get_basename(path));

                if (!result.ok) {
                    throw new Error(result.error);
                }

                return result.output;
            };

            // Doing both at once would delete the files that are not in HEAD.
            await run('restore', '--source=HEAD', '--staged');

            // Git fails if there is nothing to restore.
            if (await run('ls-files')) {
                await run('restore', '--worktree');
            }
        },
    };
}
