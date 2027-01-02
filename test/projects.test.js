// That the app fully works with projects that are set out as those on GitHub commonly are,
// each a small one in test/projects: it finds what is wrong, types, definitions and
// usages. Most have their tests apart from their source, and some have settings that leave
// the tests out. A server that is missing is downloaded, as the app would.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf } from '../src/launcher/cache.js';
import { serverFor } from '../src/launcher/language-servers.js';
import { problemApi } from '../src/launcher/problems.js';
import { outputOf } from '../src/launcher/process.js';
import { canBeHad, DOWNLOAD_TIME, openAsUser } from './as-user.js';
import { removeTree } from './remove-tree.js';

// How often to ask, in milliseconds, and how many times. Some answer with what they have
// read so far.
const INTERVAL = 250;
const TRIES = 120;

// How long a person would take to start to type, at the least, in milliseconds. Lua's server
// can lose what it finds if a file changes as it first looks at it.
const READING_TIME = 1000;

// Where each defines `greet`, and every file that uses it, with how many times, in order
// of their paths. `like` is whose layout it has, and `directory` where it is, if not by
// its own name. `made` is what a build would have left, from the path of the folder, and
// `mistake` what to write that is wrong, if not as MISTAKES has it. `tests` are the files to
// ask from, if not those that IS_TEST finds, and `definitions` where it is found to be
// defined from them, if not only in the source.
const PROJECTS = {
    'javascript-commonjs': {
        like: 'expressjs/express',
        source: 'lib/greeter.js',
        usages: { 'lib/greeter.js': 2, 'test/greeter.js': 2 },
    },
    'javascript-declared': {
        like: 'sindresorhus/p-limit',
        // What is imported is what is declared, as TypeScript has it.
        definitions: { 'index.d.ts': 1 },
        tests: ['test.js'],
        source: 'index.js',
        usages: { 'index.d.ts': 1, 'index.js': 1, 'test.js': 2 },
    },
    'typescript-whole': {
        like: 'nestjs/typescript-starter',
        source: 'src/greeter.ts',
        usages: { 'src/greeter.spec.ts': 2, 'src/greeter.ts': 1, 'test/greeter.e2e-spec.ts': 2 },
    },
    'typescript-base-url': {
        like: 'hoppscotch/hoppscotch',
        source: 'src/greeter.ts',
        usages: { 'src/greeter.ts': 1, 'test/greeter.spec.ts': 2 },
    },
    'typescript-shared-config': {
        like: 'inclusion-numerique/mediature',
        source: 'packages/greeter/src/greeter.ts',
        usages: { 'packages/greeter/src/greeter.ts': 1, 'packages/greeter/test/greeter.spec.ts': 2 },
    },
    'typescript-source-only': {
        like: 'sindresorhus/ky',
        source: 'source/index.ts',
        usages: { 'source/index.ts': 1, 'test/greet.ts': 2 },
    },
    'typescript-references': {
        like: 'honojs/hono',
        source: 'src/greeter.ts',
        usages: { 'src/greeter.test.ts': 2, 'src/greeter.ts': 1 },
    },
    'typescript-monorepo': {
        like: 'vuejs/core',
        source: 'packages/core/src/index.ts',
        usages: {
            'packages/core/__tests__/greet.spec.ts': 2,
            'packages/core/src/index.ts': 1,
            'packages/loud/__tests__/shout.spec.ts': 2,
        },
    },
    'python-src': {
        like: 'pallets/flask',
        source: 'src/greeter/greeting.py',
        usages: { 'src/greeter/__init__.py': 2, 'src/greeter/greeting.py': 1, 'tests/test_greeting.py': 2 },
    },
    'python-src-only': {
        like: 'psf/requests',
        source: 'src/greeter/greeting.py',
        usages: { 'src/greeter/__init__.py': 2, 'src/greeter/greeting.py': 1, 'tests/test_greeting.py': 2 },
    },
    'python-flat': {
        like: 'encode/httpx',
        source: 'greeter/greeting.py',
        usages: { 'greeter/__init__.py': 2, 'greeter/greeting.py': 1, 'tests/test_greeting.py': 2 },
    },
    'python-lib': {
        like: 'sqlalchemy/sqlalchemy',
        source: 'lib/greeter/greeting.py',
        usages: { 'lib/greeter/__init__.py': 2, 'lib/greeter/greeting.py': 1, 'test/test_greeting.py': 2 },
    },
    'python-workspace': {
        like: 'langchain-ai/langchain',
        source: 'libs/core/greeter_core/greeting.py',
        usages: {
            'libs/core/greeter_core/__init__.py': 2,
            'libs/core/greeter_core/greeting.py': 1,
            'libs/core/tests/unit_tests/test_greeting.py': 2,
            'libs/loud/greeter_loud/__init__.py': 2,
            'libs/loud/tests/unit_tests/test_shout.py': 2,
        },
    },
    'python-rust': {
        like: 'pydantic/pydantic-core',
        source: 'python/greeter/greeting.py',
        usages: { 'python/greeter/__init__.py': 2, 'python/greeter/greeting.py': 1, 'tests/test_greeting.py': 2 },
    },
    'python-stubs': {
        like: 'python-attrs/attrs',
        definitions: { 'greeter.py': 1, 'greeter.pyi': 1 },
        tests: ['test_greeter.py'],
        source: 'greeter.py',
        usages: { 'greeter.py': 1, 'greeter.pyi': 1, 'test_greeter.py': 2 },
    },
    'rust-crate': {
        like: 'dtolnay/anyhow',
        source: 'src/lib.rs',
        usages: { 'src/lib.rs': 2, 'tests/greet.rs': 2 },
    },
    'rust-workspace': {
        like: 'BurntSushi/ripgrep',
        source: 'crates/greeting/src/lib.rs',
        usages: { 'crates/core/main.rs': 1, 'crates/greeting/src/lib.rs': 1, 'tests/tests.rs': 2 },
    },
    'rust-features': {
        like: 'dtolnay/syn',
        source: 'src/greeting.rs',
        usages: { 'src/greeting.rs': 1, 'src/lib.rs': 1, 'tests/greet.rs': 2 },
    },
    'rust-native': {
        like: 'elixir-explorer/explorer',
        source: 'native/greeter/src/lib.rs',
        usages: { 'native/greeter/src/lib.rs': 2, 'native/greeter/tests/greet.rs': 2 },
    },
    'c-cmake': {
        like: 'DaveGamble/cJSON',
        source: 'greeter.c',
        usages: { 'greeter.c': 1, 'greeter.h': 1, 'tests/greeter_tests.c': 1 },
    },
    'c-make': {
        like: 'curl/curl',
        source: 'lib/greeter.c',
        usages: { 'lib/greeter.c': 1, 'lib/greeter.h': 1, 'tests/unit/greeter_test.c': 1 },
    },
    'cpp-cmake': {
        like: 'fmtlib/fmt',
        source: 'src/greeter.cc',
        usages: { 'include/greeter/greeter.h': 1, 'src/greeter.cc': 1, 'test/greeter-test.cc': 1 },
    },
    'cpp-cmake, once built': {
        like: 'fmtlib/fmt',
        directory: 'cpp-cmake',
        made: (folder) => ({
            'build/compile_commands.json': JSON.stringify(['src/greeter.cc', 'test/greeter-test.cc'].map((file) => ({
                directory: `${folder}/build`,
                command: `c++ -I${folder}/include -c ${folder}/${file}`,
                file: `${folder}/${file}`,
            }))),
        }),
        source: 'src/greeter.cc',
        usages: { 'include/greeter/greeter.h': 1, 'src/greeter.cc': 1, 'test/greeter-test.cc': 1 },
    },
    'cpp-root-includes': {
        like: 'google/leveldb',
        tests: ['db/greeting_test.cc'],
        source: 'db/greeting.cc',
        usages: { 'db/greeting.cc': 1, 'db/greeting.h': 1, 'db/greeting_test.cc': 1 },
    },
    'cpp-header-only': {
        like: 'chriskohlhoff/asio',
        source: 'include/greeter/greeter.ipp',
        usages: { 'include/greeter/greeter.hpp': 1, 'include/greeter/greeter.ipp': 1, 'test/greeter_test.cpp': 1 },
    },
    'cpp-angled': {
        like: 'facebook/folly',
        source: 'greeter/text/Greeter.cpp',
        usages: { 'greeter/text/Greeter.cpp': 1, 'greeter/text/Greeter.h': 1, 'greeter/text/test/GreeterTest.cpp': 1 },
    },
    'cpp-standard': {
        like: 'xlang-foundation/xlang',
        mistake: ['greet(Person{.name = "Ada"})', 'greet(1)'],
        source: 'include/greeter/greeter.hpp',
        usages: { 'include/greeter/greeter.hpp': 1, 'test/greeter_test.cpp': 1 },
    },
    'php-composer': {
        like: 'Seldaek/monolog',
        source: 'src/Greeter/Greeter.php',
        usages: { 'src/Greeter/Greeter.php': 1, 'tests/Greeter/GreeterTest.php': 1 },
    },
    'php-drupal': {
        like: 'drupal/drupal',
        tests: ['src/Controller/GreeterController.php'],
        source: 'greeter.module',
        usages: { 'greeter.module': 1, 'src/Controller/GreeterController.php': 1 },
    },
    'php-phpt': {
        like: 'nette/utils',
        source: 'src/Greeter.php',
        usages: { 'src/Greeter.php': 1, 'tests/Greeter.greet.phpt': 1 },
    },
    'php-templates': {
        like: 'magento/magento2',
        tests: ['view/frontend/templates/greeter.phtml'],
        source: 'Block/Greeter.php',
        usages: { 'Block/Greeter.php': 1, 'view/frontend/templates/greeter.phtml': 1 },
    },
    'lua-module': {
        like: 'nvim-lua/plenary.nvim',
        source: 'lua/greeter/init.lua',
        usages: { 'lua/greeter/init.lua': 1, 'tests/greeter_spec.lua': 1 },
    },
    'lua-root': {
        like: 'kikito/middleclass',
        tests: ['spec/greeter_spec.lua'],
        source: 'greeter.lua',
        usages: { 'greeter.lua': 1, 'spec/greeter_spec.lua': 1 },
    },
    'lua-love': {
        like: 'a327ex/BYTEPATH',
        tests: ['main.lua'],
        source: 'greeter.lua',
        usages: { 'greeter.lua': 1, 'main.lua': 1 },
    },
    'lua-neovim': {
        like: 'numToStr/Comment.nvim',
        tests: ['plugin/greeter.lua'],
        source: 'lua/greeter/init.lua',
        usages: { 'lua/greeter/init.lua': 1, 'plugin/greeter.lua': 1 },
    },
    'shell-script': {
        like: 'nvm-sh/nvm',
        // There are none in Shell.
        hasTypes: false,
        source: 'greeter.sh',
        usages: { 'greeter.sh': 1, 'test/greeter_test.sh': 1 },
    },
    'shell-bats': {
        like: 'bats-core/bats-assert',
        hasTypes: false,
        source: 'src/greeter.bash',
        usages: { 'src/greeter.bash': 1, 'test/greeter.bats': 1 },
    },
    'shell-commands': {
        like: 'asdf-vm/asdf-nodejs',
        hasTypes: false,
        tests: ['bin/greeter'],
        source: 'lib/utils.sh',
        usages: { 'bin/greeter': 1, 'lib/utils.sh': 1 },
    },
    'java-maven': {
        like: 'google/gson',
        source: 'src/main/java/com/example/greeter/Greeter.java',
        usages: {
            'src/main/java/com/example/greeter/Greeter.java': 1,
            'src/test/java/com/example/greeter/GreeterTest.java': 1,
        },
    },
    'java-gradle': {
        like: 'spring-projects/spring-petclinic',
        source: 'src/main/java/com/example/greeter/Greeter.java',
        usages: {
            'src/main/java/com/example/greeter/Greeter.java': 1,
            'src/test/java/com/example/greeter/GreeterTest.java': 1,
        },
    },
    'java-ant': {
        like: 'apache/ant',
        source: 'src/main/com/example/greeter/Greeter.java',
        usages: {
            'src/main/com/example/greeter/Greeter.java': 1,
            'src/tests/junit/com/example/greeter/GreeterTest.java': 1,
        },
    },
    'kotlin-gradle': {
        like: 'InsertKoinIO/koin',
        source: 'src/main/kotlin/com/example/greeter/Greeter.kt',
        usages: {
            'src/main/kotlin/com/example/greeter/Greeter.kt': 1,
            'src/test/kotlin/com/example/greeter/GreeterTest.kt': 1,
        },
    },
    'scala-sbt': {
        like: 'scopt/scopt',
        // Scala 3's compiler does not tell Metals of any other.
        mistake: ['greet("Ada")', 'greet("Ada"))'],
        source: 'src/main/scala/greeter/Greeter.scala',
        usages: {
            'src/main/scala/greeter/Greeter.scala': 1,
            'src/test/scala/greeter/GreeterSuite.scala': 1,
        },
    },
    'scala-sbt-2': {
        like: 'scallop/scallop',
        source: 'src/main/scala/greeter/Greeter.scala',
        usages: {
            'src/main/scala/greeter/Greeter.scala': 1,
            'src/test/scala/greeter/GreeterSuite.scala': 1,
        },
    },
    'scala-modules': {
        like: 'scalatra/scalatra',
        source: 'core/src/main/scala/greeter/Greeter.scala',
        usages: {
            'core/src/main/scala/greeter/Greeter.scala': 1,
            'core/src/test/scala/greeter/GreeterSuite.scala': 1,
            'loud/src/main/scala/loud/Loud.scala': 1,
        },
    },
    'go-module': {
        like: 'spf13/cobra',
        source: 'greeter.go',
        usages: { 'greeter.go': 1, 'greeter_test.go': 1 },
    },
    'go-tags': {
        like: 'elastic/go-elasticsearch',
        tests: ['greeter/greeter_integration_test.go'],
        source: 'greeter/greeter.go',
        usages: { 'greeter/greeter.go': 2, 'greeter/greeter_integration_test.go': 1 },
    },
    'ruby-gem': {
        like: 'rack/rack',
        source: 'lib/greeter.rb',
        usages: { 'lib/greeter.rb': 1, 'test/greeter_test.rb': 1 },
    },
    'ruby-rake': {
        like: 'jekyll/jekyll',
        source: 'lib/greeter.rb',
        usages: { 'Rakefile': 1, 'lib/greeter.rb': 1, 'rake/everyone.rake': 1, 'test/greeter_test.rb': 1 },
    },
};

const IS_TEST = /(^|\/)(tests?|__tests__)\/|[._](test|spec)\./;

// What to write in a test that is wrong, by the language: what it is in place of, and that.
// If the server can tell, it is only wrong by how the source defines `greet`.
const MISTAKES = {
    javascript: ["greet('Ada')", "greet('Ada'))"],
    typescript: ["greet('Ada')", 'greet(1)'],
    python: ['greet("Ada")', 'greet(1)'],
    rust: ['greet("Ada")', 'greet()'],
    c: ['greet("Ada")', 'greet()'],
    cpp: ['greet("Ada")', 'greet()'],
    php: ["greet('Ada')", "grete('Ada')"],
    lua: ['greet("Ada")', 'greet({})'],
    shellscript: ['"$(greet Ada)"', '$(greet Ada)'],
    java: ['greet("Ada")', 'greet(1)'],
    kotlin: ['greet("Ada")', 'greet(1)'],
    scala: ['greet("Ada")', 'greet(1)'],
    go: ['greet("Ada")', 'greet(1)'],
    ruby: ["greet('Ada')", "greet('Ada'))"],
};

const HERE = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('projects');

const delay = (time = INTERVAL) => new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, time, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    });
});

function copyTree(from, to) {
    if (from.query_file_type(Gio.FileQueryInfoFlags.NONE, null) !== Gio.FileType.DIRECTORY) {
        from.copy(to, Gio.FileCopyFlags.NONE, null, null);
        return;
    }

    GLib.mkdir_with_parents(to.get_path(), 0o700);

    for (const info of from.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)) {
        copyTree(from.get_child(info.get_name()), to.get_child(info.get_name()));
    }
}

const textOf = (path) => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

// Where `greet` is first in a text, from 0.
function placeOfGreet(text) {
    const lines = text.split('\n');
    const line = lines.findIndex((each) => /\bgreet\b/.test(each));

    return [line, lines[line].search(/\bgreet\b/)];
}

// The places found, as { name: how many }.
const countsOf = ({ files }) => Object.fromEntries(files.map(({ name, snippets }) =>
    [name, snippets.flatMap(({ matches }) => matches).length]));

// Asks until the answer `isRight`, or for as long as it may take. Gives the last.
async function askUntil(ask, isRight) {
    let found;

    for (let i = 0; i < TRIES; i++) {
        found = await ask();
        if (isRight(found)) break;
        await delay();
    }

    return found;
}

const isSame = (expected) => (found) => JSON.stringify(found) === JSON.stringify(expected);

// Keeps what is wrong in each file, as the page does, by its path.
function problemsOf(api) {
    const all = new Map();

    const listen = async () => {
        for (;;) {
            for (const { path, problems } of await api.nextProblems()) {
                all.set(path, problems.map(({ start, message }) => ({ line: start.line, message })));
            }
        }
    };

    listen();

    return all;
}

async function removeCache(folder, { container }) {
    if (!container) return;

    const { id, own } = cacheOf(folder, container.name);
    await outputOf(['podman', 'rm', '--force', '--ignore', '--time=1', `lsc-${id}`]);

    if (GLib.file_test(own, GLib.FileTest.EXISTS)) {
        removeTree(Gio.File.new_for_path(own));
    }
}

describe('everything works in a project like', () => {
    for (const [name, project] of Object.entries(PROJECTS)) {
        const { like, directory = name, made, source, usages, mistake, hasTypes = true } = project;
        const { tests = Object.keys(usages).filter((each) => IS_TEST.test(each)), definitions = { [source]: 1 } } = project;

        it(`${like}: ${name}`, async () => {
            if (!await canBeHad(source)) {
                pending('the app cannot download its server, and it is not installed');
                return;
            }

            const { server, language } = serverFor(source);
            const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
            const api = problemApi();
            const wrong = problemsOf(api);

            try {
                copyTree(HERE.get_child(directory), Gio.File.new_for_path(folder));

                for (const [each, text] of Object.entries(made?.(folder) ?? {})) {
                    GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${each}`), 0o700);
                    GLib.file_set_contents(`${folder}/${each}`, text);
                }

                // Only the source is open, as a server finds what is in any open file.
                const path = `${folder}/${source}`;
                const text = textOf(path);
                await openAsUser(api, folder, path, 1, text);
                expect(await api.findsUsages(path)).withContext('can find usages').toBe(true);
                expect(await api.findsDefinitions(path)).withContext('can find definitions').toBe(true);
                expect(await api.findsTypes(path)).withContext('can find types').toBe(true);

                const used = async () => countsOf(await api.findUsages(folder, path, ...placeOfGreet(text)));
                expect(await askUntil(used, isSame(usages))).withContext('usages').toEqual(usages);

                for (const each of tests) {
                    const test = `${folder}/${each}`;
                    const code = textOf(test);
                    const place = placeOfGreet(code);
                    await openAsUser(api, folder, test, 1, code);

                    const defined = async () => countsOf(await api.findDefinitions(folder, test, ...place));
                    expect(await askUntil(defined, isSame(definitions)))
                        .withContext(`definition from ${each}`).toEqual(definitions);

                    const usedFromTest = async () => countsOf(await api.findUsages(folder, test, ...place));
                    expect(await askUntil(usedFromTest, isSame(usages)))
                        .withContext(`usages from ${each}`).toEqual(usages);

                    if (hasTypes) {
                        const type = await askUntil(() => api.findType(test, ...place), (found) => found?.includes('greet'));
                        expect(type).withContext(`type in ${each}`).toContain('greet');
                    }
                }

                const [from, to] = mistake ?? MISTAKES[language];
                const test = tests.map((each) => `${folder}/${each}`).find((each) => textOf(each).includes(from));
                const code = textOf(test);
                const line = code.slice(0, code.indexOf(from)).split('\n').length - 1;
                const isFound = (found) => found?.some((each) => each.line === line);
                await delay(READING_TIME);
                await api.changeDocument(test, 2, code.replace(from, to));
                const mistakes = await askUntil(() => wrong.get(test), isFound);
                expect(isFound(mistakes)).withContext(`finds a mistake on line ${line}, of ${JSON.stringify(mistakes)}`)
                    .toBe(true);

                await api.changeDocument(test, 3, code);

                for (const each of [source, ...tests].map((one) => `${folder}/${one}`)) {
                    const left = await askUntil(() => wrong.get(each) ?? [], isSame([]));
                    expect(left).withContext(`nothing wrong in ${each}`).toEqual([]);
                }
            }
            finally {
                api.stopServers();
                removeTree(Gio.File.new_for_path(folder));
                await removeCache(folder, server);
            }
        }, DOWNLOAD_TIME);
    }
});
