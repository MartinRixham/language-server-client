// What the language servers themselves find, each if it is there: most come with
// the app, once Meson has downloaded them.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { findServer } from '../src/launcher/find-server.js';
import { serverFor } from '../src/launcher/language-servers.js';
import { problemApi } from '../src/launcher/problems.js';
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
