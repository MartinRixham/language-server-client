import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf, CONTAINERS } from './cache.js';
import { downloadedServer, onHost } from './find-server.js';
import { LanguageClient } from './language-client.js';
import { outputOf } from './process.js';
import { filesIn } from './project.js';

// So that SELinux lets it read the project, without changing the files' labels.
// It is kept from the rest by what it is given, which is as little as it needs.
const PODMAN_RUN = ['podman', 'run', '--rm', '-i', '--security-opt=label=disable',
    '--security-opt=no-new-privileges', '--cap-drop=all'];

const join = (...names) => GLib.build_filenamev(names);

const exists = (path) => GLib.file_test(path, GLib.FileTest.EXISTS);

const volume = (from, to, options) => `--volume=${from}:${to}:${options}`;

// Podman would take what is after a colon as where to put it, or an option.
const canMount = (path) => !path.includes(':');

const environment = (variables) => Object.entries(variables).map(([name, value]) => `--env=${name}=${value}`);

const withImages = ({ images = {} }) => Object.entries(images)
    .map(([path, other]) => `--mount=type=image,source=${other},destination=${path}`);

const succeeds = async (argv) => await outputOf(onHost(argv)) !== null;

const namesIn = (directory) => [...Gio.File.new_for_path(directory).enumerate_children('standard::name',
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)].map((info) => info.get_name());

// How many directories down to look for a project.
const MAX_DEPTH = 3;

// What has others' projects in it, or what was built.
const NOT_OWN = /^(\..*|node_modules|vendor|third_party|target|build|dist)$/;

// What of a folder is a project, by where there is a file with one of these names:
// { root, projects }. The projects are the nearest directory that has one, from
// the folder up, or else those in the folder, or, if it is to look `deep`, in the nearest
// to the top of what is in it, but not in other repositories. The root has all that they may need in
// it, up to the highest directory that has one, short of the user's home. If it is to
// be the `whole` of a project, it is that alone if there is one in the folder.
export function projectsOf(folder, names, { whole = false, deep = false, home = GLib.get_home_dir() } = {}) {
    const isProject = (directory) => names.some((name) => exists(join(directory, name)));
    const above = [];

    for (let directory = folder; directory !== home && directory !== '/'; directory = GLib.path_get_dirname(directory)) {
        if (isProject(directory)) {
            above.push(directory);
        }
    }

    if (above.length) return { root: above.at(-1), projects: [above[0]] };

    let directories = [folder];
    let projects = [];

    for (let depth = 0; depth < (deep ? MAX_DEPTH : 1) && !projects.length; depth++) {
        directories = directories.flatMap((directory) => namesIn(directory)
            .filter((name) => depth === 0 || !NOT_OWN.test(name))
            .map((name) => join(directory, name)))
            .filter((path) => GLib.file_test(path, GLib.FileTest.IS_DIR));
        projects = directories.filter(isProject);
        directories = directories.filter((path) => !NOT_OWN.test(GLib.path_get_basename(path)) && !exists(join(path, '.git')));
    }

    return { root: whole && projects.length === 1 ? projects[0] : folder, projects };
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

// Has a server see `project`, which it can write in, with all that is in the real one
// at `root` in it, which it cannot write to.
const partsOf = (root, project, writes) => [
    volume(project, root, 'rw'),
    ...namesIn(root)
        .filter((name) => name !== '.git' && name !== writes)
        .map((name) => join(root, name))
        .filter((path) => exists(path) && canMount(path))
        .map((path) => volume(path, path, 'ro')),
];

// Makes the directory for partsOf, with one in it for what the server `writes`. What
// else is in it was for Podman to put the parts on, and they may have changed.
export function makeProject(built, writes) {
    const project = join(built, 'project');
    GLib.mkdir_with_parents(join(project, writes), 0o700);

    for (const name of namesIn(project)) {
        if (name !== writes) {
            // This removes a file, or a directory if it is empty.
            GLib.remove(join(project, name));
        }
    }

    return project;
}

// What runs a container's server, given where everything is. The project is not to
// be changed by what is in it, which can run there, nor is anything that another
// container uses, and it has no network to tell anyone of what it reads.
//
// Only when `importing` has it the network, and can then write what it downloads,
// and beside the project's files, though not to them.
export function containerCommand(container, places, importing = false) {
    const { image, variables = () => ({}), command } = container;
    const { id, server, root, packages, built, library, project } = places;

    return [
        ...PODMAN_RUN, ...(importing ? [] : ['--network=none']), '--workdir=/',
        // One that is still stopping would be in the way.
        `--name=lsc-${id}`, '--replace', '--stop-timeout=1',
        ...(server ? [volume(command ? server : GLib.path_get_dirname(server), '/server', 'ro')] : []),
        ...(project ? partsOf(root, project, container.writes) : [volume(root, root, importing ? 'O' : 'ro')]),
        volume(packages, packages, importing ? 'rw' : 'ro'),
        ...(library ? [volume(library, library, 'ro')] : []),
        volume(built, built, 'rw'),
        ...withImages(container),
        ...environment(variables(places)),
        image, ...(command?.({ ...places, server: '/server' }) ?? [`/server/${GLib.path_get_basename(server)}`]),
    ];
}

// What stands for all that says how a project is made, and what imports it.
async function stateOf({ image, images, imports: { patterns }, libraryName }, places) {
    const { root, server } = places;
    const state = new GLib.Checksum(GLib.ChecksumType.SHA256);
    state.update(JSON.stringify([image, images, server ? GLib.path_get_basename(server) : libraryName]));

    for (const path of (await filesIn(root, typeof patterns === 'function' ? patterns(places) : patterns)).toSorted()) {
        state.update(`\0${path}\0`);
        state.update(GLib.file_get_contents(path)[1]);
    }

    return state.get_string();
}

// Finds what is in a project, and downloads what that needs, so that the server can do
// without the network after. That runs what is in the project. Gives whether it could.
// Each of the `steps` is a command, or null if there is no need of it. If it
// `isDone` when a notification says so, the server does that itself.
async function importProject(container, places, folder, isProject) {
    const { steps = [], isDone } = container.imports;
    let isComplete = true;

    for (const step of steps) {
        const command = step(places, isProject);

        // The next may still be of use if one fails.
        isComplete = (!command || await succeeds([
            ...PODMAN_RUN, `--workdir=${places.root}`, volume(places.root, places.root, 'O'),
            volume(places.packages, places.packages, 'rw'), volume(places.library, places.library, 'ro'),
            ...withImages(container), ...environment(container.variables(places)),
            container.image, ...command,
        ])) && isComplete;
    }

    return (!isDone || await importWithServer(container, places, folder)) && isComplete;
}

async function importWithServer(container, places, folder) {
    const { isDone, hasFailed, last } = container.imports;
    const request = typeof last === 'function' ? last(places) : last;
    let failed = false;
    let done;
    const finished = new Promise((resolve) => { done = resolve; });

    const client = new LanguageClient(onHost(containerCommand(container, places, true)), folder,
        await container.options({ ...places, importing: true }), () => { }, {
            onNotification: (method, params) => {
                failed ||= hasFailed(method, params);

                if (isDone(method, params)) {
                    done(true);
                }
            },
        });

    const isImported = await Promise.race([finished, client.gone.then(() => false)])
        && !(await client.request(...request)).error;
    await client.stop();
    // With the network, it may not stop when asked to.
    await succeeds(['podman', 'rm', '--force', '--ignore', '--time=1', `lsc-${places.id}`]);

    return isImported && !failed;
}

// Has a server run in a container, with the compiler and packages that it needs, if
// the user has no compiler of their own for the project in `folder`, or that would
// run what is in it. Gives { argv, options, folder, configuration, configurationFor, isReady,
// moved, forget }, which are for LanguageClient, or { guess: true } if that is not possible, and it has to do
// without what the project says. Null if there is no need.
//
// It is all downloaded the first time, and `tell` is called with what the user is
// to know of that. `get` downloads the server itself, if the app can, and `agrees` gives
// a promise of whether the user agrees to download the rest.
export async function containServer(server, folder, tell, get, agrees) {
    const { container } = server;
    if (!container) return null;

    const { name, image, images = {}, installed, imports } = container;
    const { root, projects } = projectsOf(folder, container.projects, { whole: container.whole, deep: container.deep });
    if (!projects.length && !container.alone) return null;
    if (installed && await succeeds(['sh', '-c', installed])) return null;

    const cannot = (why) => {
        tell(`${why}, so not all of the code will be understood`);

        return { guess: true };
    };

    if (!await succeeds(['podman', '--version'])) return cannot(`Podman is not installed, to run ${name} in a container`);

    if (![CONTAINERS, root].every(canMount)) return cannot(`${name} cannot run in a container in a folder with a colon in its path`);

    // One that the app does not download is in its library.
    const program = server.downloaded ? await downloadedServer(server, get) : null;
    if (server.downloaded && !program) return null;

    const { id, own, packages, built } = cacheOf(root, name);
    const libraries = join(CONTAINERS, 'libraries');
    const library = container.library ? join(libraries, container.libraryName ?? image.replace(/[^\w.-]/g, '-')) : null;

    for (const directory of [packages, built, libraries]) {
        GLib.mkdir_with_parents(directory, 0o700);
    }

    const wanted = [];

    for (const each of [image, ...Object.values(images)]) {
        if (!await succeeds(['podman', 'image', 'exists', each])) {
            wanted.push(each);
        }
    }

    const hasLibrary = !library || exists(library);
    const isNew = wanted.length > 0 || !hasLibrary;
    const isMetered = () => Gio.NetworkMonitor.get_default().get_network_metered();

    if (isNew) {
        if (isMetered()) return cannot(`${name} has not been downloaded, as this connection is metered`);

        if (!await agrees()) return { guess: true };

        tell(`Downloading ${name}, to understand the code…`);

        // It is there only once all of it is.
        const fetched = (!wanted.length || await succeeds(['podman', 'pull', '--quiet', ...wanted]))
            && (hasLibrary || await succeeds([
                ...PODMAN_RUN, volume(libraries, libraries, 'rw'), ...withImages(container),
                ...environment(container.variables({ root, packages, built, library })), image,
                'sh', '-c', container.library, 'sh', library,
            ]));

        if (!fetched) return cannot(`${name} could not be downloaded`);
    }

    const lock = container.lock ? lockOf({ root, projects }, container.lock, packages) : null;
    const project = container.writes ? makeProject(built, container.writes) : null;
    const nearest = projects.length === 1 ? projects[0] : folder;
    const isAround = container.around && projects.some((path) => folder.startsWith(`${path}/`));
    const inside = container.whole ? root : imports || isAround ? nearest : folder;
    const places = { id, server: program, root, projects, inside, packages, built, library, lock, project };
    let isComplete = true;
    let isImported = false;
    const record = join(own, 'imported');

    if (container.fetch) {
        // This has the network, so it runs nothing of the project's. It can write
        // beside the project's files, as some tools have to, but not to them.
        isComplete = await succeeds([
            ...PODMAN_RUN, '--workdir=/', volume(root, root, 'O'), volume(packages, packages, 'rw'),
            ...environment(container.variables(places)),
            image, 'sh', '-c', container.fetch, 'sh', ...projects,
        ]);
    }

    if (imports && (projects.length || imports.alone)) {
        const state = async () => `${await stateOf(container, places)} ${inside}`;

        if (!exists(record) || new TextDecoder().decode(GLib.file_get_contents(record)[1]) !== await state()) {
            tell('Importing the project, to understand the code…');
            isImported = true;
            isComplete = await importProject(container, places, inside, projects.length > 0);

            if (isComplete) {
                // What it is of can depend on what was found.
                GLib.file_set_contents(record, await state());
            }
        }
    }

    if (!isComplete) {
        tell('Some of what the project needs could not be downloaded, or understood');
    }
    else if (isNew || isImported) {
        tell(`${name} is ready`);
    }

    container.prepare?.(places);

    return {
        argv: onHost(containerCommand(container, places)),
        options: await container.options({ ...places, importing: false }),
        folder: container.folder?.(places) ?? inside,
        // Has it imported again the next time, even if its files are then as they were.
        forget: () => GLib.unlink(record),
        configuration: container.configuration?.(places),
        configurationFor: container.configurationFor?.(places),
        isReady: container.saysReady?.(places) === false ? undefined : container.isReady,
        // What it writes is elsewhere, and can have what the user is to see.
        moved: container.moved?.(places) ?? (project && { from: join(root, container.writes), to: join(project, container.writes) }),
    };
}
