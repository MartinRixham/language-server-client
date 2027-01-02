import GLib from 'gi://GLib';

import { runGit } from './git.js';

// A server given more than this would be long at reading them.
const MAX_FILES = 10_000;

const join = (...names) => GLib.build_filenamev(names);

// Whether any of the directories, or any that they are in, has a file of one of
// these names.
function hasAbove(directories, names) {
    const all = new Set(directories);

    // What is added while going through a set is gone through too.
    for (const directory of all) {
        all.add(GLib.path_get_dirname(directory));
    }

    return [...all].some((directory) =>
        names.some((name) => GLib.file_test(join(directory, name), GLib.FileTest.EXISTS)));
}

// The paths of the files in a folder that match Git's patterns, without what
// .gitignore leaves out. It need not be in a repository.
export async function filesIn(folder, patterns) {
    const git = GLib.find_program_in_path('git');
    if (!git) return [];

    // It has a match for nothing in every file that is not empty.
    const { output } = await runGit(git, folder,
        'grep', '--no-index', '--exclude-standard', '--no-full-name', '-l', '-z', '-e', '', '--', ...patterns);

    return output.split('\0').filter((name) => name).map((name) => join(folder, name));
}

// The lines that match a regular expression in the files of a folder that match Git's
// patterns, as [{ path, line }], without those that .gitignore leaves out.
export async function linesIn(folder, expression, patterns) {
    const git = GLib.find_program_in_path('git');
    if (!git) return [];

    const { output } = await runGit(git, folder,
        'grep', '--no-index', '--exclude-standard', '--no-full-name', '--no-color', '--no-line-number', '-I', '-z', '-E',
        '-e', expression, '--', ...patterns);

    return output.split('\n').filter((found) => found.includes('\0')).map((found) => {
        const [name, line] = found.split('\0');

        return { path: join(folder, name), line };
    });
}

// What to tell a server of what is in a folder, if nothing there does: { options,
// file }, which are more options to start it with, and a file to give it as if it
// were there, { path, language, text }. Either can be undefined. If something does, there
// are only those options that `found` gives.
export async function projectIn(folder, { names, patterns, options, file, found } = {}) {
    if (!names) return {};

    const withFound = async () => (found ? { options: await found(folder) } : {});

    if (hasAbove([folder], names)) return withFound();

    if (file) {
        return { file: { ...file, path: join(folder, file.name) } };
    }

    const paths = await filesIn(folder, patterns);

    if (!paths.length || paths.length > MAX_FILES) return {};
    if (hasAbove(paths.map((path) => GLib.path_get_dirname(path)), names)) return withFound();

    return { options: await options(paths, folder, patterns) };
}
