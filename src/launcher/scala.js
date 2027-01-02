import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

// How Scala's language server, Metals, is run in a container. It would have another
// server compile the project, but can do without if it is told how the project is
// made. So sbt is run once to say that, which does run what is in the project, and
// Metals needs neither it nor the network after.

const METALS = '2.0.0-RC1';
const SBT_LAUNCHER = '1.12.0';
const COURSIER = '2.1.27';

const SUMS = {
    coursier: '8d1e0d684a55c09828b7afda481139472d87a18e0544bb875e2e5e3e300f64b3',
    sbt: 'a4f78ef1afcf69bbbd0ddc69caf8bcaa04e643d526712d654417b232248932fb',
};

// Any sbt since 1.5 runs on this one.
const JAVA = '17.0.21.1_2';
const JAVA_HOME = '/java-17/opt/java/openjdk';

// The version of files that are in no project.
const DEFAULT_SCALA = '3.3.7';

// What has sbt write how a project is made: see there.
const EXPORTER = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('scala/LscExport.scala');

const join = (...names) => GLib.build_filenamev(names);

const exists = (path) => GLib.file_test(path, GLib.FileTest.EXISTS);

const read = (path) => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

const buildOf = (packages) => join(packages, 'mbt.json');

// Metals uses these parts of Java's compiler, which are not for others to use.
const COMPILER = ['api', 'code', 'comp', 'file', 'jvm', 'main', 'model', 'parser', 'platform', 'processing',
    'resources', 'tree', 'util'];

// Downloads Metals, and what starts sbt, to the path it is given. Java reads
// arguments from a file, as there are too many of its libraries to name here.
const LIBRARY = `set -e
part="$1.part"; rm -rf "$part"; mkdir -p "$part/metals"; cd "$part"
curl -fsSL -o coursier.jar https://github.com/coursier/coursier/releases/download/v${COURSIER}/coursier.jar
echo "${SUMS.coursier}  coursier.jar" | sha256sum -c
curl -fsSL -o sbt.jar https://repo1.maven.org/maven2/org/scala-sbt/sbt-launch/${SBT_LAUNCHER}/sbt-launch-${SBT_LAUNCHER}.jar
echo "${SUMS.sbt}  sbt.jar" | sha256sum -c
COURSIER_CACHE=/tmp/cache java -jar coursier.jar fetch org.scalameta:metals_2.13:${METALS} > /tmp/jars
path=; n=100
while read -r jar; do n=$((n + 1)); cp "$jar" "metals/$n.jar"; path="$path:$1/metals/$n.jar"; done < /tmp/jars
printf -- '-cp\\n"%s"\\n' "\${path#:}" > classpath
mv -T "$part" "$1"`;

// Metals finds files with Git, so is given an index of its own, whether or not the
// project has one.
const START = `git init -q; echo .metals > "$GIT_DIR/info/exclude"
for files in '*.scala' '*.java' '*.sc'; do git add -A -- "$files"; done 2> /dev/null
exec "$@"`;

const metalsCommand = ({ built, library }) => [
    'sh', '-c', START, 'sh',
    'java', `@${library}/classpath`, `-Duser.home=${built}/home`,
    '-Xmx1G', '-Xss4m', '-XX:+UseSerialGC',
    ...COMPILER.flatMap((name) => ['exports', 'opens']
        .map((what) => `--add-${what}=jdk.compiler/com.sun.tools.javac.${name}=ALL-UNNAMED`)),
    '-Dmetals.http=off', '-Dmetals.disable-show-message-request=on',
    'scala.meta.metals.Main',
];

// The projects in a build, as sbt said, or none if it has not.
function projectsIn(packages) {
    try {
        return Object.values(JSON.parse(read(buildOf(packages))).namespaces);
    }
    catch {
        return [];
    }
}

const isScala3 = ({ scalaVersion }) => scalaVersion.startsWith('3');

// Has sbt say how the project is made, without the user's own settings for it.
function exportBuild({ packages, library }, isProject) {
    if (!isProject) return null;

    const plugins = join(packages, 'sbt', 'plugins');
    GLib.mkdir_with_parents(plugins, 0o700);
    GLib.file_set_contents(join(plugins, 'LscExport.scala'), read(EXPORTER.get_path()));

    return [
        'java', '-Xmx1G', '-Xss4m', '-XX:+UseSerialGC', `-Duser.home=${packages}`,
        `-Dsbt.global.base=${packages}/sbt`, `-Dsbt.boot.directory=${packages}/boot`, `-Dsbt.ivy.home=${packages}/ivy`,
        '-Dsbt.supershell=false', '-Dsbt.server.autostart=false',
        '-jar', `${library}/sbt.jar`, 'lscExport',
    ];
}

// What has the compiler that Metals uses for a version of Scala. There are others for
// some older ones, which it then does without.
function compilerFor(version) {
    if (version.startsWith('2.12.')) return `org.scalameta:mtags_2.12.21:${METALS}`;
    if (version.startsWith('2.13.')) return `org.scalameta:mtags_2.13.18:${METALS}`;

    return version.startsWith('3.') ? `org.scala-lang:scala3-presentation-compiler_3:${version}` : null;
}

// Metals would download these once it looks at a file, which it cannot without the
// network. Each is by itself, as they are not to agree on what they need, and it is
// no failure if there is none for a version.
function fetchCompilers({ packages }) {
    const versions = projectsIn(packages).map(({ scalaVersion }) => scalaVersion);
    const compilers = new Set([DEFAULT_SCALA, ...versions].map(compilerFor).filter((compiler) => compiler));
    // It wants this whatever the version.
    compilers.add('org.scala-lang:scala-library:2.13.18');

    return ['sh', '-c', 'for compiler; do java -jar "$LSC_COURSIER" fetch "$compiler" || echo "no $compiler"; done',
        'sh', ...compilers];
}

export const scalaContainer = {
    name: 'Scala',
    projects: ['build.sbt'],
    // An sbt project can have others in it, which are part of it.
    whole: true,
    alone: true,
    // It has Git.
    image: 'docker.io/library/buildpack-deps:trixie-scm',
    images: { '/java-17': `docker.io/library/eclipse-temurin:${JAVA}-jdk` },
    library: LIBRARY,
    libraryName: `metals-${METALS}`,
    command: metalsCommand,
    variables: ({ root, packages, built, library }) => ({
        JAVA_HOME,
        PATH: `${JAVA_HOME}/bin:/usr/bin:/bin`,
        COURSIER_CACHE: `${packages}/coursier`,
        GIT_DIR: `${built}/git`,
        GIT_WORK_TREE: root,
        LSC_COURSIER: `${library}/coursier.jar`,
        LSC_ROOT: root,
        LSC_OUTPUT: buildOf(packages),
    }),
    // It writes this in the project.
    writes: '.metals',
    prepare({ packages, project }) {
        const build = buildOf(packages);

        if (exists(build)) {
            GLib.file_set_contents(join(project, '.metals', 'mbt.json'), read(build));
        }
    },
    imports: {
        alone: true,
        // Scala 3's compiler knows of the project only what it was compiled to.
        patterns: ({ packages }) => ['*.sbt', '*build.properties', ':(glob)**/project/*.scala',
            ...(projectsIn(packages).some(isScala3) ? ['*.scala'] : [])],
        steps: [exportBuild, fetchCompilers],
    },
    configuration: (places) => scalaContainer.configurationFor(places)(''),
    configurationFor({ packages }) {
        const hasScala2 = projectsIn(packages).some((project) => !isScala3(project));

        return (path) => ({
            metals: {
                preferredBuildServer: 'MBT',
                fallbackScalaVersion: DEFAULT_SCALA,
                // What its compiler finds wrong, in place of only what is not valid Scala. But
                // Scala 3's finds nothing, and files in no project are taken to be that. It has
                // none for what sbt reads, and finds nothing there either unless this is off.
                presentationCompilerDiagnostics: hasScala2 && !path.endsWith('.sbt'),
            },
        });
    },
    // Until then, it takes what it is asked of to be in no project, and goes on doing so.
    // It does not say so if there is none.
    isReady: (method, { statusType, show, text } = {}) =>
        method === 'metals/status' && statusType === 'module' && show && text !== 'importing...',
    saysReady: ({ packages }) => projectsIn(packages).length > 0,
    options: () => ({}),
};
