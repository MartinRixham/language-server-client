// What the servers are told of a folder, from what is in it.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { clangProject, quotedIn, standardIn } from '../src/launcher/c.js';
import { goSettings, testTagsIn } from '../src/launcher/go.js';
import { sourcePathsIn } from '../src/launcher/java.js';
import { luaSettings } from '../src/launcher/lua.js';
import { pythonSettings } from '../src/launcher/python.js';
import { featuresOf, ownRustOptions } from '../src/launcher/rust.js';
import { typescriptSettings, withoutBaseUrl } from '../src/launcher/typescript.js';
import { removeTree } from './remove-tree.js';

describe('what a server is told of a folder', () => {
    let folder;

    const write = (name, text = 'x\n') => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${name}`), 0o700);
        GLib.file_set_contents(`${folder}/${name}`, text);
    };

    beforeEach(() => { folder = GLib.Dir.make_tmp('lsc-XXXXXX'); });

    afterEach(() => removeTree(Gio.File.new_for_path(folder)));

    it('is where C has headers that are included from elsewhere', async () => {
        const paths = ['/p/db/a.h', '/p/db/a.c', '/p/lib/b.h', '/p/test/c.c'];
        const include = (path, name) => ({ path, name });
        expect(quotedIn(paths, [include('/p/db/a.c', 'db/a.h')])).toEqual(['/p']);
        expect(quotedIn(paths, [include('/p/test/c.c', 'b.h'), include('/p/test/c.c', 'db/a.h'), include('/p/db/a.c', 'b.h')]))
            .toEqual(['/p/lib', '/p']);
        // It is beside it, or not there.
        expect(quotedIn(paths, [include('/p/db/a.c', 'a.h'), include('/p/test/c.c', '../lib/b.h'), include('/p/db/a.c', 'd.h')]))
            .toEqual([]);

        // In angle brackets, it is not looked for beside it.
        expect(quotedIn(paths, [include('/p/db/a.c', 'a.h')], true)).toEqual(['/p/db']);

        write('lib/b.h');
        write('lib/b.ipp');
        write('test/c.c', '#  include "b.h"\n#include <stdio.h>\n');
        const { compilationDatabaseChanges: changes } = await clangProject(
            ['lib/b.h', 'lib/b.ipp', 'test/c.c'].map((name) => `${folder}/${name}`), folder, ['*.c', '*.h', '*.ipp']);
        expect(changes[`${folder}/test/c.c`].compilationCommand)
            .toEqual(['clang', '-iquote', `${folder}/lib`, `${folder}/test/c.c`]);
        expect(changes[`${folder}/lib/b.ipp`].compilationCommand).toContain('-xc++-header');
        expect(Object.keys(changes)).not.toContain(`${folder}/lib/b.h`);
    });

    it('is where C has what it includes in angle brackets, after the system\'s own', async () => {
        write('a/b.h');
        write('a/c.c', '#include <a/b.h>\n#include <stdio.h>\n');
        const { compilationDatabaseChanges: changes } = await clangProject(
            ['a/b.h', 'a/c.c'].map((name) => `${folder}/${name}`), folder, ['*.c', '*.h']);
        expect(changes[`${folder}/a/c.c`].compilationCommand).toEqual(['clang', '-idirafter', folder, `${folder}/a/c.c`]);
    });

    it('is which version of C++ a project is in, if clang has an older one', async () => {
        const standardOf = (...lines) => standardIn(lines.map((line) => ({ line })));
        expect(standardOf('set(CMAKE_CXX_STANDARD 20)')).toBe(20);
        expect(standardOf('target_compile_features(a PUBLIC cxx_std_17)', "  default_options: ['cpp_std=c++23'],")).toBe(23);
        expect(standardOf('CXXFLAGS += -std=gnu++2a')).toBe(20);
        expect(standardOf('set(CMAKE_CXX_STANDARD 14)', '# set(CMAKE_CXX_STANDARD 20)', 'CFLAGS = -std=c23')).toBe(null);

        write('CMakeLists.txt', 'set(CMAKE_CXX_STANDARD 20)\n');
        const { compilationDatabaseChanges: changes, fallbackFlags } = await clangProject(
            ['a.cc', 'b.c'].map((name) => `${folder}/${name}`), folder, ['*.cc', '*.c']);
        expect(changes[`${folder}/a.cc`].compilationCommand).toContain('-std=gnu++20');
        expect(changes[`${folder}/b.c`].compilationCommand).toEqual(['clang', `${folder}/b.c`]);
        expect(fallbackFlags).toEqual(['-std=gnu++20']);
    });

    it('is where each Python project has its modules', async () => {
        write('setup.py');
        write('lib/a/__init__.py');
        write('libs/core/pyproject.toml');
        write('libs/core/src/b.py');
        write('other/lib/c.py');
        write('rust/pyproject.toml');
        write('rust/python/d.py');
        expect(await pythonSettings(folder)).toEqual({ python: { analysis: {
            extraPaths: [`${folder}/lib`, `${folder}/libs/core`, `${folder}/libs/core/src`,
                `${folder}/rust`, `${folder}/rust/python`],
        } } });
    });

    it('is of Busted only if there are tests in it', async () => {
        write('a.lua');
        expect((await luaSettings(folder)).Lua.workspace.library).toEqual([]);
        write('spec/a_spec.lua');
        expect((await luaSettings(folder)).Lua.workspace.library).toContain('${3rd}/busted/library');
    });

    it('is what a game or a plugin in Lua is given, only if it is one', async () => {
        write('main.lua', 'local glove = {}\nglove.on()\n');
        write('a.lua', 'local my = {}\nmy.vim.api.b()\n');
        const { Lua: none } = await luaSettings(folder);
        expect(none.workspace.library).toEqual([]);
        expect(none.diagnostics).toBe(undefined);

        write('main.lua', 'function love.draw() end\n');
        write('a.lua', 'vim.api.b()\n');
        const { Lua: both } = await luaSettings(folder);
        expect(both.workspace.library).toEqual(['${3rd}/love2d/library']);
        expect(both.diagnostics).toEqual({ globals: ['vim'] });
    });

    it('is which tags Go\'s tests need, but not those that leave anything out', async () => {
        const tagged = (path, line) => ({ path, line: `//go:build ${line}` });
        expect(testTagsIn([
            tagged('a_test.go', 'integration && linux && go1.21'), tagged('b_test.go', '(e2e || slow) && !race'),
            tagged('c.go', '!slow'), tagged('d.go', 'extra'),
        ])).toEqual(['e2e', 'integration']);

        write('a.go', 'package a\n');
        expect(await goSettings(folder)).toEqual({ gopls: {} });
        write('a_test.go', '//go:build integration\n\npackage a\n');
        expect(await goSettings(folder)).toEqual({ gopls: { buildFlags: ['-tags=integration'] } });
    });

    it('is where Java\'s packages start', async () => {
        write('src/main/a/b/C.java', '// It is\npackage a.b;\n');
        write('src/main/D.java', 'class D { }\n');
        write('src/tests/a/CTest.java', 'package a ;\n');
        write('wrong/E.java', 'package f;\n');
        expect(await sourcePathsIn(folder)).toEqual(['src/main', 'src/tests']);
    });

    it('is the features that a Rust project is documented with', () => {
        const package_ = '[package]\nname = "a"\n';
        const features = '[features]\nfull = [\n  "b",\n]\n';
        expect(featuresOf([`${package_}${features}[package.metadata.docs.rs]\nall-features = true\n`, package_])).toBe('all');
        expect(featuresOf([`${features}[package.metadata.docs.rs]\nfeatures = [\n  "full",\n  "c",\n]\n`])).toEqual(['full', 'c']);
        expect(featuresOf([`${package_}${features}`])).toBe(null);
        expect(featuresOf([`${package_}[package.metadata.docs.rs]\nall-features = true\n`])).toBe(null);
        expect(featuresOf([`${features}[package.metadata.docs.rs]\nall-features = true\n`, features])).toBe(null);
    });

    it('is where Rust has a project that is far down, and never to run what is in it', async () => {
        const cargo = { buildScripts: { enable: false } };
        write('near/Cargo.toml');
        expect(await ownRustOptions(folder)).toEqual({ cargo });
        removeTree(Gio.File.new_for_path(`${folder}/near`));
        write('native/a/Cargo.toml');
        expect(await ownRustOptions(folder)).toEqual({ linkedProjects: [`${folder}/native/a/Cargo.toml`], cargo });
    });

    it('is settings for TypeScript that say with paths what baseUrl did', async () => {
        const text = `{
            // "baseUrl": "not",
            "extends": "./a.json", /* b */
            "compilerOptions": { "baseUrl": "./src", "strict": true, "paths": { "@/*": ["./*", "../c//d/*",], }, },
        }`;
        expect(withoutBaseUrl(text)).toEqual({
            extends: './a.json',
            compilerOptions: { strict: true, paths: { '@/*': ['./src/*', './src/../c/d/*'], '*': ['./src/*'] } },
        });
        expect(withoutBaseUrl('{ "compilerOptions": { "baseUrl": "." } }').compilerOptions.paths).toEqual({ '*': ['./*'] });
        expect(withoutBaseUrl('{ "compilerOptions": { "strict": true } }')).toBe(null);
        expect(withoutBaseUrl('{')).toBe(null);

        write('tsconfig.json', '{ "compilerOptions": { "baseUrl": "." } }');
        write('a/tsconfig.json', '{}');
        write('node_modules/b/tsconfig.json', '{ "compilerOptions": { "baseUrl": "." } }');
        expect((await typescriptSettings(folder)).map(({ path }) => path)).toEqual([`${folder}/tsconfig.json`]);

        // Others can extend one of any name, but not all that have it are settings.
        write('config/base.json', '{ "compilerOptions": { "baseUrl": "." } }');
        write('cypress.json', '{ "baseUrl": "http://localhost" }');
        expect((await typescriptSettings(folder)).map(({ path }) => path).toSorted())
            .toEqual([`${folder}/config/base.json`, `${folder}/tsconfig.json`]);
    });
});
