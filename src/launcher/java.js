import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import { filesIn, linesIn } from './project.js';

// How Java's language server is run, by a container or the user's own Java. To know
// what is in a project it has to import it, which runs what is in a Gradle one, and
// may in a Maven one. So that is only done in a container.

const JAVA = '25.0.5.1_2';

// Older versions of Gradle do not run on that one. It is told to use this.
const OLD_JAVA = '17.0.21.1_2';
const OLD_HOME = '/java-17/opt/java/openjdk';

const LAUNCHER = 'plugins/org.eclipse.equinox.launcher_1.8.0.v20260804-1928.jar';

// The oldest that the server runs on.
export const MIN_JAVA = 21;

export const JAVA_BUILDS = ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];

// Where packages start in a folder, relative to it, from what the files there say that
// they are in. Those in no package have their own directory, if it is in no other of these.
export async function sourcePathsIn(folder) {
    const named = new Map((await linesIn(folder, '^[[:space:]]*package[[:space:]]+[^;]+;', ['*.java'])).map(({ path, line }) =>
        [path, line.replace(/^\s*package\s+|\s*;.*$/g, '').split(/\s*\.\s*/).join('/')]));
    const directories = (await filesIn(folder, ['*.java'])).flatMap((path) => {
        const directory = GLib.path_get_dirname(path);
        const name = named.get(path);
        if (!name) return [directory];

        return directory.endsWith(`/${name}`) ? [directory.slice(0, -name.length - 1)] : [];
    });
    const all = [...new Set(directories)];

    // One cannot be in another.
    return all.filter((path) => !all.some((other) => path.startsWith(`${other}/`)))
        .map((path) => path.slice(folder.length + 1)).toSorted();
}

// What the server says of a Maven project's own file. It reads that from disk, and only
// when it starts or is told that it has changed.
export const javaBuilds = {
    names: ['pom.xml'],
    changed: (uri) => ['java/projectConfigurationUpdate', { uri }],
    // It has no network by then, so cannot tell whether there is such a thing as what it was not
    // given before. What is run without that fails too.
    known: (diagnostics) => {
        const isOffline = ({ message }) => message.startsWith('Offline / ');
        if (!diagnostics.some(isOffline)) return diagnostics;

        return diagnostics.filter((each) => !isOffline(each) && !each.message.startsWith('Failed to execute mojo '));
    },
};

const settings = (imports) => ({
    // What is defined in a library can be read, though it is not in a file.
    extendedClientCapabilities: { classFileContentsSupport: true },
    settings: {
        java: {
            // It would write what it compiles in the project.
            autobuild: { enabled: false },
            ...imports,
        },
    },
});

// The arguments that start the server in `server`, which keeps what it knows of a
// project in `built`. What it downloads is in `packages`, if that is given.
export function javaCommand({ server, built, packages }) {
    return [
        'java',
        '-Declipse.application=org.eclipse.jdt.ls.core.id1',
        '-Declipse.product=org.eclipse.jdt.ls.core.product',
        '-Dosgi.bundles.defaultStartLevel=4',
        '-Dosgi.checkConfiguration=true',
        `-Dosgi.sharedConfiguration.area=${server}/config_linux`,
        '-Dosgi.sharedConfiguration.area.readOnly=true',
        '-Dosgi.configuration.cascaded=true',
        // Otherwise it would write these in the project.
        '-Djava.import.generatesMetadataFilesAtProjectRoot=false',
        ...(packages ? [`-Duser.home=${packages}`] : []),
        '-Xmx1G',
        '-XX:+UseSerialGC',
        '--add-modules=ALL-SYSTEM',
        '--add-opens=java.base/java.util=ALL-UNNAMED',
        '--add-opens=java.base/java.lang=ALL-UNNAMED',
        '-jar', `${server}/${LAUNCHER}`,
        '-configuration', `${built}/configuration`,
        '-data', `${built}/workspace`,
    ];
}

const NO_IMPORTS = { import: { gradle: { enabled: false }, maven: { enabled: false } } };

export const javaOptions = settings(NO_IMPORTS);

// What it is to know of a folder that no build file is in. By itself it takes only the code
// that is by the first open file to be there.
const filesSettings = async (folder) => {
    const sourcePaths = await sourcePathsIn(folder);

    return sourcePaths.length ? { project: { sourcePaths } } : {};
};

export const javaFilesOptions = async (paths, folder) => settings({ ...NO_IMPORTS, ...await filesSettings(folder) });

// With nothing to say what is in the project, it finds out from the first open file.
export const javaOptionsFor = (path) => ({ triggerFiles: [Gio.File.new_for_path(path).get_uri()] });

export const javaSources = {
    schemes: ['jdt'],
    request: (uri) => ['java/classFileContents', { uri }],
    read: (text) => ({ text, extension: 'java' }),
};

export const javaContainer = {
    name: 'Java',
    projects: JAVA_BUILDS,
    // It is of use without one, and needs Java for that too.
    alone: true,
    image: `docker.io/library/eclipse-temurin:${JAVA}-jdk`,
    images: { '/java-17': `docker.io/library/eclipse-temurin:${OLD_JAVA}-jdk` },
    command: javaCommand,
    imports: {
        // What says how a project is made, and so when to import it again.
        patterns: ['*pom.xml', '*.gradle', '*.gradle.kts', '*gradle.properties', '*gradle-wrapper.properties', '*.versions.toml'],
        // Whether a notification says that it has finished.
        isDone: (method, { type } = {}) => method === 'language/status' && type === 'ServiceReady',
        hasFailed: (method, { type, message } = {}) =>
            method === 'language/status' && type === 'ProjectStatus' && message !== 'OK',
        // It answers this once it has saved what it found.
        last: ['java/buildWorkspace', true],
    },
    options: async ({ importing, projects, inside }) => settings({
        ...(projects.length ? {} : await filesSettings(inside)),
        import: {
            gradle: { enabled: true, offline: { enabled: !importing }, java: { home: OLD_HOME } },
            maven: { enabled: true, offline: { enabled: !importing } },
        },
        configuration: {
            runtimes: [
                { name: 'JavaSE-17', path: OLD_HOME },
                { name: 'JavaSE-25', path: '/opt/java/openjdk', default: true },
            ],
        },
    }),
};
