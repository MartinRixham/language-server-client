import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { javaContainer } from './java.js';

// How Kotlin's language server is run in a container. It has Gradle or Maven say how
// a project is made, which runs what is in it, so it does that once, with the
// network. It can write down what it found, and then needs neither.

const VERSION = '271.6135.0';
const KOTLIN = '2.5.0';
const MAVEN = '3.9.16';

const SUMS = {
    aarch64: '275753f169c46c596d09caae44858077b625a57e164ddea5273441b7fd783353',
    x86_64: 'e0407b58bd94622dad6ceb8752cb146b970fdaa12ee6ea8d34d36a1b1f9fd08d',
    maven: '80ffca22aed9e8b9713a232f3394fd81d7f20322df75efdb2b047dbd3e3a23bb',
    kotlin: '6163cdd7e635d01bf9f0329f9b4e7f67bb46454497c235e82d129fee470183a7',
    sources: '8e6c2a82c7f257186b72a5272d8ecd288008cdb97e86e51592b7b2bc0648464a',
};

// Any Gradle since 7.3 runs on this one. The server has its own.
const JAVA = '17.0.21.1_2';
const JAVA_HOME = '/java-17/opt/java/openjdk';

const GRADLE_FILES = ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];

const join = (...names) => GLib.build_filenamev(names);

const uriOf = (path) => Gio.File.new_for_path(path).get_uri();

// Downloads the server, Maven, and what is in Kotlin itself, to the path it is given.
const LIBRARY = `set -e
rm -rf "$1.part"
mkdir -p "$1.part/server" "$1.part/maven"
cd "$1.part"

fetch() {
    curl -fsSL -o "$1" "$2"
    echo "$3  $1" | sha256sum --check --quiet
}

case "$(uname -m)" in
    aarch64) end=-aarch64 sum=${SUMS.aarch64} ;;
    x86_64) end= sum=${SUMS.x86_64} ;;
    *) exit 1 ;;
esac

fetch server.tar.gz "https://download.jetbrains.com/language-server/kotlin-server/${VERSION}/kotlin-server-${VERSION}$end.tar.gz" "$sum"
tar -xzf server.tar.gz -C server --strip-components=1 --no-same-owner
rm server.tar.gz

maven=https://repo1.maven.org/maven2
fetch maven.tar.gz "$maven/org/apache/maven/apache-maven/${MAVEN}/apache-maven-${MAVEN}-bin.tar.gz" ${SUMS.maven}
tar -xzf maven.tar.gz -C maven --strip-components=1 --no-same-owner
rm maven.tar.gz

kotlin="$maven/org/jetbrains/kotlin/kotlin-stdlib/${KOTLIN}/kotlin-stdlib-${KOTLIN}"
fetch kotlin-stdlib-${KOTLIN}.jar "$kotlin.jar" ${SUMS.kotlin}
fetch kotlin-stdlib-${KOTLIN}-sources.jar "$kotlin-sources.jar" ${SUMS.sources}

mv -T "$1.part" "$1"`;

// A project can ask for any version of Java. This has Gradle download it, if the
// project does not itself say where from.
const INIT = `initscript {
    repositories { gradlePluginPortal() }
    dependencies { classpath 'org.gradle.toolchains:foojay-resolver:1.0.0' }
}

settingsEvaluated { settings ->
    if (org.gradle.util.GradleVersion.current() >= org.gradle.util.GradleVersion.version('7.6')
        && !settings.pluginManager.hasPlugin('org.gradle.toolchains.foojay-resolver')) {
        settings.pluginManager.apply(org.gradle.toolchains.foojay.FoojayToolchainsConventionPlugin)
    }
}
`;

// What it finds in an import that fails has no modules, and is not to replace what
// it found before. This does all that is done with what it wrote, as the project
// can have changed it, so the app is not to.
const START = `if [ -w "$LSC_PACKAGES" ]; then
    mkdir -p "$GRADLE_USER_HOME/init.d"
    printf %s "$LSC_INIT" > "$GRADLE_USER_HOME/init.d/lsc.gradle"
fi

mkdir -p "$HOME" "$LSC_BUILT/found" "$LSC_BUILT/workspace"
cd "$LSC_BUILT"

if grep -qs '"modules"' found/workspace.json; then
    mv found/workspace.json project.json
fi

if [ -e project.json ]; then
    cp project.json workspace/workspace.json
else
    printf %s "$LSC_FILES" > workspace/workspace.json
fi

cd /
exec "$@"`;

// The files of a folder that has no project, or one that could not be understood.
const filesOf = (root, library) => JSON.stringify({
    modules: [{
        name: 'files',
        dependencies: [
            { type: 'library', name: 'kotlin-stdlib', scope: 'compile' },
            { type: 'moduleSource' },
            { type: 'sdk', name: 'java', kind: 'JavaSDK' },
        ],
        contentRoots: [{ path: root, sourceRoots: [{ path: root, type: 'java-source' }] }],
    }],
    libraries: [{
        name: 'kotlin-stdlib',
        type: 'COMPILE',
        roots: [
            { path: `${library}/kotlin-stdlib-${KOTLIN}.jar` },
            { path: `${library}/kotlin-stdlib-${KOTLIN}-sources.jar`, type: 'SOURCES' },
        ],
    }],
    sdks: [{ name: 'java', type: 'JavaSDK', version: 'JDK_17', homePath: JAVA_HOME, additionalData: '' }],
});

const isReady = (method) => method === 'intellij/ready-for-test';

const isGradle = (folder) => GRADLE_FILES.some((name) => GLib.file_test(join(folder, name), GLib.FileTest.EXISTS));

export const kotlinContainer = {
    name: 'Kotlin',
    projects: ['pom.xml', ...GRADLE_FILES],
    // What is at the top says which others are in it.
    whole: true,
    alone: true,
    // It has curl.
    image: 'docker.io/library/buildpack-deps:trixie-scm',
    images: { '/java-17': `docker.io/library/eclipse-temurin:${JAVA}-jdk` },
    library: LIBRARY,
    libraryName: `kotlin-${VERSION}`,
    command: ({ built, library }) => [
        'sh', '-c', START, 'sh',
        `${library}/server/bin/intellij-server`, '--stdio', '--data-sharing=none', `--system-path=${built}/system`,
    ],
    variables: ({ root, packages, built, library }) => ({
        // The server does not start if it cannot write in this.
        HOME: `${built}/home`,
        GRADLE_USER_HOME: `${packages}/gradle`,
        MAVEN_OPTS: `-Duser.home=${packages}`,
        JAVA_HOME,
        PATH: `${library}/maven/bin:${JAVA_HOME}/bin:/usr/bin:/bin`,
        IJ_JAVA_OPTIONS: `-Xmx1536m -Duser.home=${built}/home`,
        LSC_PACKAGES: packages,
        LSC_BUILT: built,
        LSC_INIT: INIT,
        LSC_FILES: filesOf(root, library),
    }),
    imports: {
        patterns: javaContainer.imports.patterns,
        isDone: isReady,
        hasFailed: (method, { folders = [] } = {}) =>
            method === 'intellij/workspaceImportState' && folders.some(({ status }) => status !== 'SUCCESS'),
        last: ({ built }) => ['workspace/executeCommand', { command: 'exportWorkspace', arguments: [`${built}/found`] }],
    },
    isReady,
    // It reads what is in the project from there, by its full path.
    folder: ({ built }) => `${built}/workspace`,
    options: ({ importing, inside, built }) => ({
        indexDir: `${built}/index`,
        buildTools: importing ? { [uriOf(inside)]: isGradle(inside) ? 'gradle' : 'maven' }
            : { [uriOf(`${built}/workspace`)]: 'json' },
    }),
};

// Where a library has no source, it makes some of what it was compiled to.
export const kotlinSources = {
    name: 'kotlin',
    schemes: ['jar', 'jrt'],
    request: (uri) => ['workspace/executeCommand', { command: 'decompile', arguments: [uri] }],
    read: ({ code, language } = {}) => ({ text: code, extension: language === 'java' ? 'java' : 'kt' }),
};
