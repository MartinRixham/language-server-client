import GLib from 'gi://GLib';

import { filesIn } from './project.js';

// What says that a directory has a Python project in it. Django's has only the last.
const PROJECT = ['pyproject.toml', 'setup.py', 'setup.cfg', 'manage.py'];

// Where the code of a project can be in it, besides its top. Those that are partly in Rust
// mostly have `python`.
const SOURCES = ['src', 'lib', 'python'];

// What to tell Pyright of where the modules are of each project in a folder. It looks only
// at the top of the folder by itself, and in `src` there.
export async function pythonSettings(folder) {
    const files = await filesIn(folder, PROJECT.map((name) => `:(glob)**/${name}`));
    const projects = new Set(files.map((path) => GLib.path_get_dirname(path)).toSorted());

    const extraPaths = [...projects]
        .flatMap((project) => [project, ...SOURCES.map((name) => GLib.build_filenamev([project, name]))])
        .filter((path) => path !== folder && GLib.file_test(path, GLib.FileTest.IS_DIR));

    return { python: { analysis: { extraPaths } } };
}
