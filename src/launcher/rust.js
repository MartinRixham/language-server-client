import GLib from 'gi://GLib';

import { projectsOf } from './container.js';

// More options for rust-analyzer, from the projects in a folder, and what `cargo` is to
// have besides. It finds only those at the top of the folder, or a directory in that.
export function rustOptions(folder, projects, cargo) {
    const isFar = (project) => project.startsWith(`${folder}/`) && GLib.path_get_dirname(project) !== folder;

    return {
        ...(projects.some(isFar) && { linkedProjects: projects.map((project) => `${project}/Cargo.toml`) }),
        cargo,
    };
}

// The same, for the user's own Cargo.
export const ownRustOptions = (folder) =>
    rustOptions(folder, projectsOf(folder, ['Cargo.toml'], { deep: true }).projects, { buildScripts: { enable: false } });
