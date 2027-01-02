import GLib from 'gi://GLib';

import { projectsOf } from './container.js';
import { filesIn } from './project.js';

const read = (path) => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

// The sections of a Cargo.toml, as { name: text }.
const sectionsOf = (text) => Object.fromEntries(text.split(/^(?=\[)/m).map((section) =>
    [section.match(/^\[+([^\]]*)\]/)?.[1].trim() ?? '', section]));

// Which features rust-analyzer is to take a project to have, from the text of each
// Cargo.toml in it, or null for those that it has by default. Code that needs others
// would be left out, as many tests do. Not all may go together, but a project can say
// which its documentation is made with.
export function featuresOf(manifests) {
    const all = manifests.map(sectionsOf).filter(({ features }) => features);
    const documented = all.map((sections) => sections['package.metadata.docs.rs'] ?? '');

    if (all.length && documented.every((section) => /^all-features\s*=\s*true/m.test(section))) return 'all';
    // For many, it would have to say whose they are.
    if (all.length !== 1) return null;

    const [, features] = documented[0].match(/^features\s*=\s*\[([^\]]*)\]/m) ?? [];

    return features ? [...features.matchAll(/"([^"]*)"/g)].map(([, name]) => name) : null;
}

// More options for rust-analyzer, from the projects in a folder, and what `cargo` is to
// have besides. It finds only those at the top of the folder, or a directory in that.
export async function rustOptions(folder, projects, cargo) {
    const isFar = (project) => project.startsWith(`${folder}/`) && GLib.path_get_dirname(project) !== folder;
    const manifests = projects.length === 1 ? await filesIn(projects[0], [':(glob)**/Cargo.toml']) : [];
    const features = featuresOf(manifests.map(read));

    return {
        ...(projects.some(isFar) && { linkedProjects: projects.map((project) => `${project}/Cargo.toml`) }),
        cargo: { ...cargo, ...(features && { features }) },
    };
}

// The same, for the user's own Cargo.
export const ownRustOptions = (folder) =>
    rustOptions(folder, projectsOf(folder, ['Cargo.toml'], { deep: true }).projects, { buildScripts: { enable: false } });
