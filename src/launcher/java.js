import Gio from 'gi://Gio';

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

export const javaOptions = settings({ import: { gradle: { enabled: false }, maven: { enabled: false } } });

// With nothing to say what is in the project, it finds out from the first open file.
export const javaOptionsFor = (path) => ({ triggerFiles: [Gio.File.new_for_path(path).get_uri()] });

export const javaSources = {
    schemes: ['jdt'],
    request: (uri) => ['java/classFileContents', { uri }],
    read: (text) => ({ text, extension: 'java' }),
};

export const javaContainer = {
    name: 'Java',
    projects: ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'],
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
    options: ({ importing }) => settings({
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
