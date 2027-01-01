import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf, CONTAINERS } from './cache.js';
import { bundledServer, onHost, outputOf } from './find-server.js';
import { LanguageClient } from './language-client.js';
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

const succeeds = async (argv) => await outputOf(onHost(argv)) !== null;

// What of a folder is a project, by where there is a file with one of these names:
// { root, projects }. The projects are the nearest directory that has one, from
// the folder up, or else those in the folder. The root has all that they may need in
// it, up to the highest directory that has one, short of the user's home.
export function projectsOf(folder, names, home = GLib.get_home_dir()) {
    const isProject = (directory) => names.some((name) => exists(join(directory, name)));
    const above = [];

    for (let directory = folder; directory !== home && directory !== '/'; directory = GLib.path_get_dirname(directory)) {
        if (isProject(directory)) {
            above.push(directory);
        }
    }

    if (above.length) return { root: above.at(-1), projects: [above[0]] };

    const entries = Gio.File.new_for_path(folder).enumerate_children('standard::name',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    const projects = [...entries]
        .map((info) => join(folder, info.get_name()))
        .filter(isProject);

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

// What runs a container's server, given where everything is. The project is not to
// be changed by what is in it, which can run there, nor is anything that another
// container uses, and it has no network to tell anyone of what it reads.
//
// Only when `importing` has it the network, and can then write what it downloads,
// and beside the project's files, though not to them.
export function containerCommand(container, places, importing = false) {
    const { image, images = {}, variables = () => ({}), command } = container;
    const { id, server, root, packages, built, library } = places;

    return [
        ...PODMAN_RUN, ...(importing ? [] : ['--network=none']), '--workdir=/',
        // One that is still stopping would be in the way.
        `--name=lsc-${id}`, '--replace', '--stop-timeout=1',
        volume(command ? server : GLib.path_get_dirname(server), '/server', 'ro'),
        volume(root, root, importing ? 'O' : 'ro'),
        volume(packages, packages, importing ? 'rw' : 'ro'),
        ...(library ? [volume(library, library, 'ro')] : []),
        volume(built, built, 'rw'),
        ...Object.entries(images).map(([path, other]) => `--mount=type=image,source=${other},destination=${path}`),
        ...environment(variables(places)),
        image, ...(command?.({ ...places, server: '/server' }) ?? [`/server/${GLib.path_get_basename(server)}`]),
    ];
}

// What stands for all that says how a project is made, and what imports it.
async function stateOf({ image, images, imports }, { root, server }) {
    const state = new GLib.Checksum(GLib.ChecksumType.SHA256);
    state.update(JSON.stringify([image, images, GLib.path_get_basename(server)]));

    for (const path of (await filesIn(root, imports.patterns)).toSorted()) {
        state.update(`\0${path}\0`);
        state.update(GLib.file_get_contents(path)[1]);
    }

    return state.get_string();
}

// Has the server find what is in a project, and download what that needs, so that it
// can do without the network after. That runs what is in the project. Gives whether
// it could.
async function importProject(container, places, folder) {
    const { isDone, hasFailed, last } = container.imports;
    let failed = false;
    let done;
    const finished = new Promise((resolve) => { done = resolve; });

    const client = new LanguageClient(onHost(containerCommand(container, places, true)), folder,
        container.options({ ...places, importing: true }), () => { }, {
            onNotification: (method, params) => {
                failed ||= hasFailed(method, params);

                if (isDone(method, params)) {
                    done(true);
                }
            },
        });

    const isImported = await Promise.race([finished, client.gone.then(() => false)])
        && !(await client.request(...last)).error;
    await client.stop();
    // With the network, it may not stop when asked to.
    await succeeds(['podman', 'rm', '--force', '--ignore', '--time=1', `lsc-${places.id}`]);

    return isImported && !failed;
}

// Has a server run in a container, with the compiler and packages that it needs, if
// the user has no compiler of their own for the project in `folder`, or that would
// run what is in it. Gives { argv, options, folder }, which start it, where the
// folder is the one that it is to be told of, or { guess: true } if that is not
// possible, and it has to do without what the project says. Null if there is no need.
//
// It is all downloaded the first time, and `tell` is called with what the user is
// to know of that.
export async function containServer(server, folder, tell) {
    const { container } = server;
    if (!container) return null;

    const { name, image, images = {}, installed, imports } = container;
    const { root, projects } = projectsOf(folder, container.projects);
    if (!projects.length && !container.alone) return null;
    if (installed && await succeeds(['sh', '-c', installed])) return null;

    const program = await bundledServer(server);
    if (!program) return null;

    const cannot = (why) => {
        tell(`${why}, so not all of the code will be understood`);

        return { guess: true };
    };

    if (!await succeeds(['podman', '--version'])) return cannot(`Podman is not installed, to run ${name} in a container`);

    if (![CONTAINERS, root].every(canMount)) return cannot(`${name} cannot run in a container in a folder with a colon in its path`);

    const { id, own, packages, built } = cacheOf(root, name);
    const libraries = join(CONTAINERS, 'libraries');
    const library = container.library ? join(libraries, image.replace(/[^\w.-]/g, '-')) : null;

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

        tell(`Downloading ${name}, to understand the code…`);

        // It is there only once all of it is.
        const fetched = (!wanted.length || await succeeds(['podman', 'pull', '--quiet', ...wanted]))
            && (hasLibrary || await succeeds([
                ...PODMAN_RUN, volume(libraries, libraries, 'rw'), image,
                'sh', '-c', container.library, 'sh', library,
            ]));

        if (!fetched) return cannot(`${name} could not be downloaded`);
    }

    const lock = container.lock ? lockOf({ root, projects }, container.lock, packages) : null;
    const places = { id, server: program, root, packages, built, library, lock };
    const inside = imports && projects.length === 1 ? projects[0] : folder;
    let isComplete = true;
    let isImported = false;

    if (container.fetch) {
        // This has the network, so it runs nothing of the project's. It can write
        // beside the project's files, as some tools have to, but not to them.
        isComplete = await succeeds([
            ...PODMAN_RUN, '--workdir=/', volume(root, root, 'O'), volume(packages, packages, 'rw'),
            ...environment(container.variables(places)),
            image, 'sh', '-c', container.fetch, 'sh', ...projects,
        ]);
    }

    if (imports && projects.length) {
        const state = `${await stateOf(container, places)} ${inside}`;
        const record = join(own, 'imported');

        if (!exists(record) || new TextDecoder().decode(GLib.file_get_contents(record)[1]) !== state) {
            tell('Importing the project, to understand the code…');
            isImported = true;
            isComplete = await importProject(container, places, inside);

            if (isComplete) {
                GLib.file_set_contents(record, state);
            }
        }
    }

    if (!isComplete) {
        tell('Some of what the project needs could not be downloaded, or understood');
    }
    else if (isNew || isImported) {
        tell(`${name} is ready`);
    }

    return {
        argv: onHost(containerCommand(container, places)),
        options: container.options({ ...places, importing: false }),
        folder: inside,
    };
}
