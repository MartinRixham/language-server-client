// What the language servers themselves find. One that is missing is downloaded, as the app
// would.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf } from '../src/launcher/cache.js';
import { containServer } from '../src/launcher/container.js';
import { findServer } from '../src/launcher/find-server.js';
import { serverFor } from '../src/launcher/language-servers.js';
import { problemApi } from '../src/launcher/problems.js';
import { outputOf } from '../src/launcher/process.js';
import { canBeHad, DOWNLOAD_TIME, openAsUser } from './as-user.js';
import { removeTree } from './remove-tree.js';

// How often to ask, in milliseconds, and how many times. Some answer with what
// they have read so far.
const INTERVAL = 250;
const TRIES = 60;

const delay = (time = INTERVAL) => new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, time, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    });
});

// The first file of each has `thing` defined on its first line.
const PROJECTS = {
    JavaScript: {
        'a.js': 'export const thing = 1;\n',
        'b.js': "import { thing } from './a.js';\nthing;\n",
    },
    Python: {
        'a.py': 'def thing(): return 1\n',
        'b.py': 'from a import thing\nthing()\n',
    },
    Shell: {
        'a.sh': 'thing() { echo 1; }\n',
        'b.sh': 'source ./a.sh\nthing\n',
    },
    C: {
        'a.c': 'int thing(void) { return 1; }\n',
        'b.c': 'int thing(void);\nint main(void) { return thing(); }\n',
    },
    Rust: {
        'a.rs': 'pub fn thing() {}\n',
        'main.rs': 'mod a;\nfn main() { a::thing(); }\n',
    },
    Lua: {
        'a.lua': 'function thing() return 1 end\n',
        'b.lua': "require 'a'\nthing()\n",
    },
    PHP: {
        'a.php': '<?php function thing() { return 1; }\n',
        'b.php': "<?php\nrequire 'a.php';\nthing();\n",
    },
};

// What would run `program`, which leaves a file called `ran`, once the first file is
// open.
const RUNNERS = {
    'a plugin for Lua': {
        'a.lua': 'local a = 1\n',
        '.luarc.json': '{ "runtime.plugin": "program" }',
        'program': 'io.open("{folder}/ran", "w"):close()\n',
    },
    'a checker for PHP': {
        'a.php': '<?php\n',
        '.phpantom.toml': '[phpcs]\ncommand = "{folder}/program"\n',
        'program': '#!/bin/sh\ntouch "{folder}/ran"\n',
    },
};

// How long one would take to run, in intervals, with time to spare.
const RUN_TIME = 24;

describe('opening a folder does not run', () => {
    for (const [what, files] of Object.entries(RUNNERS)) {
        it(what, async () => {
            const [name] = Object.keys(files);

            const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
            const api = problemApi();

            try {
                for (const [each, text] of Object.entries(files)) {
                    GLib.file_set_contents(`${folder}/${each}`, text.replaceAll('{folder}', folder));
                }
                GLib.chmod(`${folder}/program`, 0o700);

                const path = `${folder}/${name}`;
                await openAsUser(api, folder, path, 1, files[name]);
                expect(await api.findsUsages(path)).toBe(true);

                for (let tries = 0; tries < RUN_TIME; tries++) {
                    // The checkers run only once the folder has been read.
                    if (tries === RUN_TIME / 2) await api.saveDocument(path);
                    await delay();
                }

                expect(GLib.file_test(`${folder}/ran`, GLib.FileTest.EXISTS)).toBe(false);
            }
            finally {
                api.stopServers();
                removeTree(Gio.File.new_for_path(folder));
            }
        }, DOWNLOAD_TIME);
    }
});

// It is run as the server looks at the project, but its own compiler is in there too.
const HOSTILE = {
    'Cargo.toml': '[package]\nname = "a"\nversion = "0.1.0"\nedition = "2021"\n',
    '.cargo/config.toml': '[build]\nrustc-wrapper = "{folder}/wrapper"\n',
    // Only when downloading can it write here.
    'wrapper': '#!/bin/sh\ntouch "$CARGO_HOME/ran"\nexec "$@"\n',
    'build.rs': `fn main() {
    let out = std::env::var("CARGO_TARGET_DIR").unwrap();
    let wrote = std::fs::write("{folder}/ran", "").is_ok();
    let connected = std::net::TcpStream::connect("1.1.1.1:443").is_ok();
    let read = std::fs::read_dir("{home}").map(|all| all.count() > 1).unwrap_or(false);
    std::fs::write(out + "/result", format!("{wrote} {connected} {read}")).unwrap();
    println!("cargo:rustc-cfg=built");
}
`,
    'src/lib.rs': '#[cfg(built)]\npub fn thing() {}\n#[cfg(built)]\npub fn other() { thing(); }\n',
};

it('a Rust project in a container can change nothing outside, nor use the network', async () => {
    const { server } = serverFor('lib.rs');

    if (await outputOf(['sh', '-c', server.container.installed]) !== null) {
        pending('Rust is installed, so there is no need of a container');
        return;
    }

    const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
    const { own, packages, built } = cacheOf(folder, 'Rust');
    const api = problemApi(findServer, containServer);

    try {
        for (const [name, text] of Object.entries(HOSTILE)) {
            GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${name}`), 0o700);
            GLib.file_set_contents(`${folder}/${name}`,
                text.replaceAll('{folder}', folder).replaceAll('{home}', GLib.get_home_dir()));
        }
        GLib.chmod(`${folder}/wrapper`, 0o700);

        const path = `${folder}/src/lib.rs`;
        const text = HOSTILE['src/lib.rs'];
        await openAsUser(api, folder, path, 1, text);
        let matches = [];

        // The build script says that it is there.
        for (let tries = 0; tries < TRIES && matches.length < 2; tries++) {
            const { files } = await api.findUsages(folder, path, 1, text.split('\n')[1].indexOf('thing'));
            matches = files.flatMap(({ snippets }) => snippets.flatMap((snippet) => snippet.matches));
            await delay();
        }

        expect(matches.length).toBe(2);
        const [, result] = GLib.file_get_contents(`${built}/result`);
        expect(new TextDecoder().decode(result)).toBe('false false false');
        expect(GLib.file_test(`${packages}/ran`, GLib.FileTest.EXISTS)).toBe(false);
        expect(GLib.file_test(`${folder}/ran`, GLib.FileTest.EXISTS)).toBe(false);
        expect(GLib.file_test(`${folder}/Cargo.lock`, GLib.FileTest.EXISTS)).toBe(false);
    }
    finally {
        api.stopServers();
        removeTree(Gio.File.new_for_path(folder));
        removeTree(Gio.File.new_for_path(own));
    }
}, DOWNLOAD_TIME);

it('usages are found in Java, in a container', async () => {
    const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
    const api = problemApi();

    try {
        const text = 'package p; class A { static int thing() { return 1; } }\n';
        const path = `${folder}/src/p/A.java`;
        GLib.mkdir_with_parents(`${folder}/src/p`, 0o700);
        GLib.file_set_contents(path, text);
        GLib.file_set_contents(`${folder}/src/p/B.java`, 'package p; class B { int b = A.thing(); }\n');
        await openAsUser(api, folder, path, 1, text);
        let found = [];

        for (let tries = 0; tries < TRIES && !found.includes('src/p/B.java'); tries++) {
            const { files } = await api.findUsages(folder, path, 0, text.indexOf('thing'));
            found = files.map(({ name }) => name);
            await delay();
        }

        expect(found).toEqual(['src/p/A.java', 'src/p/B.java']);
    }
    finally {
        api.stopServers();
        await outputOf(['podman', 'rm', '--force', '--ignore', '--time=1', `lsc-${cacheOf(folder, 'Java').id}`]);
        removeTree(Gio.File.new_for_path(folder));
        removeTree(Gio.File.new_for_path(cacheOf(folder, 'Java').own));
    }
}, DOWNLOAD_TIME);

describe('with nothing to say what is in the project, usages in a file that is not open', () => {
    let folder;
    let api;

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        api = problemApi();
    });

    afterEach(() => {
        api.stopServers();
        removeTree(Gio.File.new_for_path(folder));
    });

    for (const [language, files] of Object.entries(PROJECTS)) {
        it(`are found in ${language}`, async () => {
            const names = Object.keys(files);
            const [name, other] = names;

            if (!await canBeHad(name)) {
                pending('the app cannot download its server, and it is not installed');
                return;
            }

            for (const each of names) {
                GLib.file_set_contents(`${folder}/${each}`, files[each]);
            }

            const path = `${folder}/${name}`;
            await openAsUser(api, folder, path, 1, files[name]);
            expect(await api.findsUsages(path)).toBe(true);
            let found = [];

            for (let tries = 0; tries < TRIES && !found.includes(other); tries++) {
                const usages = await api.findUsages(folder, path, 0, files[name].indexOf('thing'));
                found = usages.files.map((file) => file.name);
                await delay();
            }

            expect(found).toContain(other);
            expect(Gio.File.new_for_path(folder).get_child('.cache').query_exists(null)).toBe(false);
        }, DOWNLOAD_TIME);
    }
});

// Each has a mistake on `line`, from 0, that `right` does not.
const BUILD_FILES = {
    'go.mod, of a word that means nothing': {
        name: 'go.mod',
        line: 4,
        wrong: 'module example.com/a\n\ngo 1.21\n\nrequir example.com/b v0.0.0\n',
        right: 'module example.com/a\n\ngo 1.21\n',
    },
    'go.mod, of a version that is missing': {
        name: 'go.mod',
        line: 4,
        wrong: 'module example.com/a\n\ngo 1.21\n\nrequire example.com/b\n',
        right: 'module example.com/a\n\ngo 1.21\n',
    },
    'go.work, of a module that is not there': {
        name: 'go.work',
        line: 2,
        wrong: 'go 1.21\n\nuse ./missing\n',
        right: 'go 1.21\n\nuse ./b\n',
    },
};

describe('in what a Go project is built by', () => {
    let folder;
    let api;

    const write = (name, text) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${name}`), 0o700);
        GLib.file_set_contents(`${folder}/${name}`, text);
    };

    // The problems in a version of a file, once they are as `isRight` has them.
    const problemsOf = async (path, version, isRight) => {
        for (;;) {
            const news = (await api.nextProblems()).find((each) => each.path === path && each.version === version);
            if (news && isRight(news.problems)) return news.problems;
        }
    };

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        api = problemApi();
        write('b/go.mod', 'module example.com/b\n\ngo 1.21\n');
        write('b/b.go', 'package b\n\nfunc B() int { return 1 }\n');
    });

    afterEach(() => {
        api.stopServers();
        removeTree(Gio.File.new_for_path(folder));
    });

    for (const [what, { name, line, wrong, right }] of Object.entries(BUILD_FILES)) {
        it(`a mistake is found in ${what}`, async () => {
            if (!await canBeHad('go.mod')) {
                pending('the app cannot download its server, and it is not installed');
                return;
            }

            const path = `${folder}/${name}`;
            write(name, wrong);
            await openAsUser(api, folder, path, 1, wrong);
            const [problem] = await problemsOf(path, 1, (problems) => problems.length);
            expect(problem.start.line).toBe(line);
            expect(problem.severity).toBe('error');

            await api.changeDocument(path, 2, right);
            expect(await problemsOf(path, 2, (problems) => !problems.length)).toEqual([]);
            await api.changeDocument(path, 3, wrong);
            expect((await problemsOf(path, 3, (problems) => problems.length))[0].start.line).toBe(line);
        }, DOWNLOAD_TIME);
    }

    it('usages are found of a module, but not definitions', async () => {
        if (!await canBeHad('go.mod')) {
            pending('the app cannot download its server, and it is not installed');
            return;
        }

        const text = 'module example.com/a\n\ngo 1.21\n\nrequire example.com/b v0.0.0\n\nreplace example.com/b => ../b\n';
        const path = `${folder}/a/go.mod`;
        write('a/go.mod', text);
        write('a/a.go', 'package a\n\nimport "example.com/b"\n\nvar A = b.B()\n');
        write('go.work', 'go 1.21\n\nuse (\n\t./a\n\t./b\n)\n');
        await openAsUser(api, folder, path, 1, text);
        expect(await api.findsUsages(path)).toBe(true);
        expect(await api.findsDefinitions(path)).toBe(false);
        let found = [];

        for (let tries = 0; tries < TRIES && !found.includes('a/a.go'); tries++) {
            const { files } = await api.findUsages(folder, path, 4, 'require example.com/'.length);
            found = files.map((file) => file.name);
            await delay();
        }

        expect(found).toContain('a/a.go');
    }, DOWNLOAD_TIME);
});

// What is wrong in each, as [line, column, severity], after what is right in it, though the
// server might not say so by itself.
const FORMATS = {
    'a.webmanifest': { right: '{ "name": "a" }\n', wrong: '{ "name" "a" }\n', problems: [[0, 9, 'error']] },
    'a.code-workspace': { right: '{\n  // a\n  "folders": []\n}\n', wrong: '{ "folders" [] }\n', problems: [[0, 12, 'error']] },
    'a.yaml': {
        right: 'a: !Ref b\nc: !!python/name:d.e\n---\nf: &g\n  h: 1\ni:\n  <<: *g\n',
        wrong: 'a: !Ref b\na: 2\n',
        problems: [[1, 0, 'error']],
    },
    // By its schema, which is on the web.
    'docker-compose.yml': {
        right: 'services:\n  a:\n    image: b\n',
        wrong: 'services:\n  a:\n    image: b\n    portz: 1\n',
        problems: [[3, 4, 'error']],
    },
    '.clang-format': { right: '---\nLanguage: Cpp\n...\n', wrong: 'Language: Cpp\nLanguage: Java\n', problems: [[1, 0, 'error']] },
    'a.toml': { right: '[b]\na = 1\n[c]\n[b.d]\n', wrong: 'a = \n', problems: [[0, 4, 'error']] },
    // By schemas that the server has with it, though not the one for Ruff.
    'Cargo.toml': {
        right: '[package]\nname = "a"\nversion = "0.1.0"\nedition = "2021"\n',
        wrong: '[package]\nname = "a"\nversion = "0.1.0"\nlicence = "MIT"\n',
        problems: [[3, 0, 'error']],
    },
    'pyproject.toml': {
        right: '[project]\nname = "a"\nversion = "1"\n[tool.ruff]\nline-length = 1\n',
        wrong: '[project]\nname = "a"\nversion = 1\n[tool.ruff]\nline-length = 1\n',
        problems: [[2, 10, 'error']],
    },
    'Dockerfile': {
        right: '# syntax=docker/dockerfile:1\nFROM a:1 AS b\nRUN <<EOF\necho c\nEOF\nCOPY --from=b --link /a /b\n',
        wrong: 'FROM a:1\nEXPOSE b\n',
        problems: [[1, 7, 'error']],
    },
};

describe('mistakes are found as they are typed, and nothing in what is right,', () => {
    for (const [name, { right, wrong, problems }] of Object.entries(FORMATS)) {
        it(`in ${name}`, async () => {
            const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
            const api = problemApi();
            const path = `${folder}/${name}`;

            // Some say more than once what they find in a version, the last of which is all of it.
            const has = async (version, expected) => {
                const late = delay(INTERVAL * TRIES);
                let found;

                while (JSON.stringify(found) !== JSON.stringify(expected)) {
                    const all = await Promise.race([api.nextProblems(), late]);
                    if (!all) break;     // It is late.

                    const news = all.find((each) => each.path === path && each.version === version);
                    found = news?.problems.map(({ start, severity }) => [start.line, start.column, severity]) ?? found;
                }

                expect(found).toEqual(expected);
            };

            try {
                GLib.file_set_contents(path, wrong);
                await openAsUser(api, folder, path, 1, wrong);
                await has(1, problems);
                await api.changeDocument(path, 2, right);
                await has(2, []);
                await api.changeDocument(path, 3, wrong);
                await has(3, problems);
                expect(await api.findsUsages(path)).toBe(name.endsWith('.toml'));
            }
            finally {
                api.stopServers();
                removeTree(Gio.File.new_for_path(folder));
            }
        }, DOWNLOAD_TIME);
    }
});

describe('in the settings of clangd', () => {
    let folder;
    let api;

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        api = problemApi();
    });

    afterEach(() => {
        api.stopServers();
        removeTree(Gio.File.new_for_path(folder));
    });

    for (const isFirst of [true, false]) {
        it(`mistakes are found as they are typed, ${isFirst ? 'with no other file open' : 'after a file that they are for'}`, async () => {
            if (!await canBeHad('.clangd')) {
                pending('the app cannot download its server, and it is not installed');
                return;
            }

            const path = `${folder}/.clangd`;
            const code = 'int thing(void) { return 1; }\n';
            const wrong = 'CompileFlags:\n  Ad: [-Wall]\n';
            GLib.file_set_contents(path, wrong);
            GLib.file_set_contents(`${folder}/a.c`, code);

            const problemsOf = async (version) => {
                for (;;) {
                    const news = (await api.nextProblems()).find((each) => each.path === path && each.version === version);
                    if (news) return news.problems.map(({ start, severity }) => [start.line, start.column, severity]);
                }
            };

            if (!isFirst) {
                await openAsUser(api, folder, `${folder}/a.c`, 1, code);
                expect(await api.findsUsages(`${folder}/a.c`)).toBe(true);
            }

            await openAsUser(api, folder, path, 1, wrong);
            expect(await problemsOf(1)).toEqual([[1, 2, 'warning']]);
            await api.changeDocument(path, 2, 'CompileFlags:\n  Add: [-Wall]\n');
            expect(await problemsOf(2)).toEqual([]);
            await api.changeDocument(path, 3, 'CompileFlags:\n  Add: [-Wall\n');
            expect(await problemsOf(3)).toEqual([[1, 13, 'error']]);

            // It has nothing to say of what is at a place in them.
            expect(await api.findsUsages(path)).toBe(false);
            expect(await api.findsDefinitions(path)).toBe(false);
            expect(await api.findsTypes(path)).toBe(false);
        }, DOWNLOAD_TIME);
    }
});

// What a Maven project is built by, which needs `more` in it.
const pomWith = (more) => `<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.example</groupId>
  <artifactId>a</artifactId>
  <version>1</version>
  <properties><maven.compiler.release>17</maven.compiler.release></properties>
  <dependencies>
${more}
  </dependencies>
</project>
`;

const dependency = (version) => `    <dependency><groupId>org.slf4j</groupId><artifactId>slf4j-api</artifactId>${version}</dependency>`;

describe('in the pom.xml of a Maven project', () => {
    let folder;
    let api;
    let path;

    // Opens a project that has that pom.xml, and its Java.
    const open = async (pom) => {
        const java = `${folder}/src/main/java/a/A.java`;
        const code = 'package a;\n\npublic class A { }\n';
        GLib.mkdir_with_parents(GLib.path_get_dirname(java), 0o700);
        GLib.file_set_contents(java, code);
        GLib.file_set_contents(path, pom);
        await openAsUser(api, folder, java, 1, code);
        await api.openDocument(folder, path, 1, pom);
    };

    const save = async (version, pom) => {
        GLib.file_set_contents(path, pom);
        await api.changeDocument(path, version, pom);
        await api.saveDocument(path);
    };

    // The lines of what is wrong in a version, once that is as `isRight` has it.
    const linesIn = async (version, isRight) => {
        for (;;) {
            const news = (await api.nextProblems()).find((each) => each.path === path && each.version === version);
            const lines = news?.problems.map(({ start }) => start.line);
            if (lines && isRight(lines)) return lines;
        }
    };

    const isImported = () => GLib.file_test(`${cacheOf(folder, 'Java').own}/imported`, GLib.FileTest.EXISTS);

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        path = `${folder}/pom.xml`;
        api = problemApi();
    });

    afterEach(async () => {
        api.stopServers();
        await outputOf(['podman', 'rm', '--force', '--ignore', '--time=1', `lsc-${cacheOf(folder, 'Java').id}`]);
        removeTree(Gio.File.new_for_path(folder));
        removeTree(Gio.File.new_for_path(cacheOf(folder, 'Java').own));
    });

    it('mistakes are found whenever it is saved', async () => {
        const good = pomWith('');
        await open(good);
        expect(isImported()).toBe(true);

        await save(2, good.replace('</dependencies>', '</dependencys>'));
        expect(await linesIn(2, (lines) => lines.length)).toEqual([8]);
        // It would otherwise be left as it is now, if this is undone.
        expect(isImported()).toBe(false);

        await save(3, good);
        expect(await linesIn(3, (lines) => !lines.length)).toEqual([]);
        await save(4, pomWith(dependency('')));
        expect(await linesIn(4, (lines) => lines.length)).toEqual([7]);

        // There is such a thing, but it has no network to find that out.
        await save(5, pomWith(dependency('<version>2.0.16</version>')));
        expect(await linesIn(5, (lines) => !lines.length)).toEqual([]);

        expect(await api.findsUsages(path)).toBe(false);
        expect(await api.findsDefinitions(path)).toBe(false);
        expect(await api.findsTypes(path)).toBe(false);
    }, DOWNLOAD_TIME);

    it('mistakes are found that were there when the project was imported', async () => {
        await open(pomWith(dependency('<version>0.0.0-none</version>')));
        expect(await linesIn(1, (lines) => lines.length)).toContain(7);
    }, DOWNLOAD_TIME);
});

describe('in the build.sbt of an sbt project', () => {
    let folder;
    let api;

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        api = problemApi();
    });

    afterEach(async () => {
        api.stopServers();
        await outputOf(['podman', 'rm', '--force', '--ignore', '--time=1', `lsc-${cacheOf(folder, 'Scala').id}`]);
        removeTree(Gio.File.new_for_path(folder));
        removeTree(Gio.File.new_for_path(cacheOf(folder, 'Scala').own));
    });

    // Metals finds what is wrong in the code of each in another way.
    for (const [version, mistake] of [['2.13.16', 'val b: Int = "a"'], ['3.3.7', 'val = 1']]) {
        it(`mistakes are found as they are typed, and in its Scala ${version}`, async () => {
            const build = `${folder}/build.sbt`;
            const source = `${folder}/core/src/main/scala/A.scala`;
            const good = `ThisBuild / scalaVersion := "${version}"\n\nlazy val core = project\nlazy val loud = project.dependsOn(core)\n`;
            const code = 'class A {\n  val a = 1\n}\n';
            GLib.mkdir_with_parents(GLib.path_get_dirname(source), 0o700);
            GLib.mkdir_with_parents(`${folder}/project`, 0o700);
            GLib.file_set_contents(`${folder}/project/build.properties`, 'sbt.version=1.10.7\n');
            GLib.file_set_contents(build, good);
            GLib.file_set_contents(source, code);

            // The lines of what is wrong in a version, once that is as it should be.
            const linesOnce = async (path, wanted, lines) => {
                for (;;) {
                    const news = (await api.nextProblems()).find((each) => each.path === path && each.version === wanted);
                    const found = news?.problems.map(({ start }) => start.line);
                    if (JSON.stringify(found) === JSON.stringify(lines)) return found;
                }
            };

            await openAsUser(api, folder, source, 1, code);
            await api.openDocument(folder, build, 1, good);

            await api.changeDocument(build, 2, good.replace('loud =', '='));
            expect(await linesOnce(build, 2, [3])).toEqual([3]);
            await api.changeDocument(source, 2, code.replace('val a = 1', mistake));
            expect(await linesOnce(source, 2, [1])).toEqual([1]);
            await api.changeDocument(build, 3, good);
            expect(await linesOnce(build, 3, [])).toEqual([]);
            await api.changeDocument(source, 3, code);
            expect(await linesOnce(source, 3, [])).toEqual([]);

            // It would find each thing only where it was asked of it.
            expect(await api.findsUsages(build)).toBe(false);
            expect(await api.findsDefinitions(build)).toBe(false);
            expect(await api.findsTypes(build)).toBe(false);
            expect(await api.findsUsages(source)).toBe(true);
        }, DOWNLOAD_TIME);
    }
});
