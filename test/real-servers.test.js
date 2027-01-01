// What the language servers themselves find, each if it is there: test/get-servers.js
// downloads those that the app would.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { cacheOf } from '../src/launcher/cache.js';
import { containServer } from '../src/launcher/container.js';
import { findServer } from '../src/launcher/find-server.js';
import { serverFor } from '../src/launcher/language-servers.js';
import { problemApi } from '../src/launcher/problems.js';
import { outputOf } from '../src/launcher/process.js';
import { removeTree } from './remove-tree.js';

// How often to ask, in milliseconds, and how many times. Some answer with what
// they have read so far.
const INTERVAL = 250;
const TRIES = 60;

const delay = () => new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVAL, () => {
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

            if (!await findServer(serverFor(name).server)) {
                pending('its server is not installed');
                return;
            }

            const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
            const api = problemApi();

            try {
                for (const [each, text] of Object.entries(files)) {
                    GLib.file_set_contents(`${folder}/${each}`, text.replaceAll('{folder}', folder));
                }
                GLib.chmod(`${folder}/program`, 0o700);

                const path = `${folder}/${name}`;
                await api.openDocument(folder, path, 1, files[name]);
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
        }, INTERVAL * RUN_TIME * 3);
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
    const { image, installed } = server.container;

    // It is not for a test to download it.
    if (!await findServer(server) || await outputOf(['sh', '-c', installed]) !== null
        || await outputOf(['podman', 'image', 'exists', image]) === null) {
        pending('there is no image of Rust, or no need of it');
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
        await api.openDocument(folder, path, 1, text);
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
}, INTERVAL * TRIES * 2);

it('usages are found in Java, in a container', async () => {
    const { server } = serverFor('A.java');
    const { image, images } = server.container;

    for (const each of [image, ...Object.values(images)]) {
        if (await outputOf(['podman', 'image', 'exists', each]) === null) {
            pending('there is no image of Java');
            return;
        }
    }

    const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
    const api = problemApi();

    try {
        const text = 'package p; class A { static int thing() { return 1; } }\n';
        const path = `${folder}/src/p/A.java`;
        GLib.mkdir_with_parents(`${folder}/src/p`, 0o700);
        GLib.file_set_contents(path, text);
        GLib.file_set_contents(`${folder}/src/p/B.java`, 'package p; class B { int b = A.thing(); }\n');
        await api.openDocument(folder, path, 1, text);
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
}, INTERVAL * TRIES * 2);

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

            if (!await findServer(serverFor(name).server)) {
                pending('its server is not installed');
                return;
            }

            for (const each of names) {
                GLib.file_set_contents(`${folder}/${each}`, files[each]);
            }

            const path = `${folder}/${name}`;
            await api.openDocument(folder, path, 1, files[name]);
            expect(await api.findsUsages(path)).toBe(true);
            let found = [];

            for (let tries = 0; tries < TRIES && !found.includes(other); tries++) {
                const usages = await api.findUsages(folder, path, 0, files[name].indexOf('thing'));
                found = usages.files.map((file) => file.name);
                await delay();
            }

            expect(found).toContain(other);
            expect(Gio.File.new_for_path(folder).get_child('.cache').query_exists(null)).toBe(false);
        }, INTERVAL * TRIES * 2);
    }
});
