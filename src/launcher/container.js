import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { bundledServer, onHost, outputOf } from './find-server.js';

// So that SELinux lets it read the project, without changing the files' labels.
// It is kept from the rest by what it is given, which is as little as it needs.
const PODMAN_RUN = ['podman', 'run', '--rm', '-i', '--security-opt=label=disable',
    '--security-opt=no-new-privileges', '--cap-drop=all'];

const join = (...names) => GLib.build_filenamev(names);

const CACHE = join(GLib.get_user_cache_dir(), 'lsc', 'containers');

const exists = (path) => GLib.file_test(path, GLib.FileTest.EXISTS);

const volume = (from, to, options) => `--volume=${from}:${to}:${options}`;

// Podman would take what is after a colon as where to put it, or an option.
const canMount = (path) => !path.includes(':');

const environment = (variables) => Object.entries(variables).map(([name, value]) => `--env=${name}=${value}`);

const succeeds = async (argv) => await outputOf(onHost(argv)) !== null;

// What of a folder is a project, by where there is a file called `name`:
// { root, projects }. The projects are the nearest directory that has one, from
// the folder up, or else those in the folder. The root has all that they may need in
// it, up to the highest directory that has one, short of the user's home.
export function projectsOf(folder, name, home = GLib.get_home_dir()) {
    const above = [];

    for (let directory = folder; directory !== home && directory !== '/'; directory = GLib.path_get_dirname(directory)) {
        if (exists(join(directory, name))) {
            above.push(directory);
        }
    }

    if (above.length) return { root: above.at(-1), projects: [above[0]] };

    const entries = Gio.File.new_for_path(folder).enumerate_children('standard::name',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    const projects = [...entries]
        .map((info) => join(folder, info.get_name()))
        .filter((directory) => exists(join(directory, name)));

    return { root: folder, projects };
}

// Keeps a copy of the file that says which packages a project has, as it cannot be
// written where it is, and may be out of date. If there is none, one is made here.
// Gives its path, or null if there are many projects, which have one each.
function lockOf({ root, projects }, name, packages) {
    if (projects.length > 1) return null;

    const copy = join(packages, 'lock', name);
    GLib.mkdir_with_parents(GLib.path_get_dirname(copy), 0o700);

    for (let directory = projects[0]; ; directory = GLib.path_get_dirname(directory)) {
        if (exists(join(directory, name))) {
            Gio.File.new_for_path(join(directory, name))
                .copy(Gio.File.new_for_path(copy), Gio.FileCopyFlags.OVERWRITE, null, null);
            break;
        }

        if (directory === root) break;
    }

    return copy;
}

// What is kept of a project, for no other to use: { own, packages, built }, where
// `own` has the others in it. In Flatpak the cache is the app's own, which has the
// same path on the host.
export function cacheOf(root) {
    const own = join(CACHE, 'projects', GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, root, -1));

    return { own, packages: join(own, 'packages'), built: join(own, 'built') };
}

// What runs a container's server, given where everything is. The project is not to
// be changed by what is in it, which can run there, nor is anything that another
// container uses, and it has no network to tell anyone of what it reads.
export function containerCommand({ image, variables }, { server, root, packages, built, library, lock }) {
    return [
        ...PODMAN_RUN, '--network=none',
        volume(GLib.path_get_dirname(server), '/server', 'ro'),
        volume(root, root, 'ro'),
        volume(packages, packages, 'ro'),
        volume(library, library, 'ro'),
        volume(built, built, 'rw'),
        ...environment(variables({ packages, built, lock })),
        image, `/server/${GLib.path_get_basename(server)}`,
    ];
}

// Has a server run in a container, with the compiler and packages that it needs, if
// the user has no compiler of their own for the project in `folder`. Gives
// { argv, options }, which start it, or { guess: true } if that is not possible, and
// it has to do without what the project says. Null if there is no need.
//
// It is all downloaded the first time, and `tell` is called with what the user is
// to know of that.
export async function containServer(server, folder, tell) {
    const { container } = server;
    if (!container) return null;

    const { root, projects } = projectsOf(folder, container.project);
    if (!projects.length || await succeeds(['sh', '-c', container.installed])) return null;

    const program = await bundledServer(server);
    if (!program) return null;

    const { name, image } = container;
    const cannot = (why) => {
        tell(`${name} is not installed, and ${why}, so not all of the code will be understood`);

        return { guess: true };
    };

    if (!await succeeds(['podman', '--version'])) return cannot('nor is Podman, to run it in a container');

    if (![CACHE, root].every(canMount)) return cannot('a container cannot have a folder with a colon in its path');

    const { packages, built } = cacheOf(root);
    const libraries = join(CACHE, 'libraries');
    const library = join(libraries, image.replace(/[^\w.-]/g, '-'));

    for (const directory of [packages, built, libraries]) {
        GLib.mkdir_with_parents(directory, 0o700);
    }

    const isNew = !await succeeds(['podman', 'image', 'exists', image]) || !exists(library);

    if (isNew) {
        if (Gio.NetworkMonitor.get_default().get_network_metered()) {
            return cannot('this connection is metered, so it has not been downloaded');
        }

        tell(`Downloading ${name}, to understand the code…`);

        // It is there only once all of it is.
        const fetched = await succeeds(['podman', 'pull', '--quiet', image]) && (exists(library) || await succeeds([
            ...PODMAN_RUN, volume(libraries, libraries, 'rw'), image,
            'sh', '-c', container.library, 'sh', library,
        ]));

        if (!fetched) return cannot('could not be downloaded');
    }

    const lock = lockOf({ root, projects }, container.lock, packages);

    // This has the network, so it runs nothing of the project's: see `fetch`. It can
    // write beside the project's files, as some tools have to, but not to them.
    const hasPackages = await succeeds([
        ...PODMAN_RUN, '--workdir=/', volume(root, root, 'O'), volume(packages, packages, 'rw'),
        ...environment(container.variables({ packages, built, lock })),
        image, 'sh', '-c', container.fetch, 'sh', ...projects,
    ]);

    if (!hasPackages) {
        tell('Some of the packages that the project needs could not be downloaded');
    }
    else if (isNew) {
        tell(`${name} is ready`);
    }

    return {
        argv: onHost(containerCommand(container, { server: program, root, packages, built, library, lock })),
        options: container.options({ library }),
    };
}
