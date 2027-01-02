import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { SOURCES, TRIALS } from '../src/launcher/cache.js';
import { javaBuilds } from '../src/launcher/java.js';
import { kotlinSources } from '../src/launcher/kotlin.js';
import { LanguageClient } from '../src/launcher/language-client.js';
import { serverFor } from '../src/launcher/language-servers.js';
import { problemApi } from '../src/launcher/problems.js';
import { rubyCommand, rubyContainer } from '../src/launcher/ruby.js';
import { scalaContainer } from '../src/launcher/scala.js';
import { removeTree } from './remove-tree.js';

const [SERVER] = GLib.filename_from_uri(GLib.uri_resolve_relative(
    import.meta.url, 'fake-language-server.js', GLib.UriFlags.NONE));

it('knows the server and language of a file by its name', () => {
    expect(serverFor('a.TS').language).toBe('typescript');
    expect(serverFor('a.h').server.command).toEqual(['clangd']);
    expect(serverFor('package.json').language).toBe('json');
    expect(serverFor('tsconfig.build.json').language).toBe('jsonc');
    expect(serverFor('a.webmanifest').language).toBe('json');
    expect(serverFor('a.geojson').language).toBe('json');
    expect(serverFor('a.code-workspace').language).toBe('jsonc');
    expect(serverFor('a.jsonl')).toBe(null);
    for (const name of ['a.yaml', 'a.yml', '.clang-format', '.clang-tidy']) {
        expect(serverFor(name).language).withContext(name).toBe('yaml');
    }
    expect(serverFor('Cargo.toml').language).toBe('toml');
    expect(serverFor('Cargo.lock')).toBe(null);
    expect(serverFor('Dockerfile').language).toBe('dockerfile');
    expect(serverFor('a.Containerfile').language).toBe('dockerfile');
    expect(serverFor('a.kt').language).toBe('kotlin');
    expect(serverFor('Rakefile').language).toBe('ruby');
    // It would be downloaded for any Gradle project.
    expect(serverFor('build.gradle.kts')).toBe(null);
    expect(serverFor('constructor')).toBe(null);
    // By the whole of its name, as others that end in the same way are something else.
    expect(serverFor('go.mod').language).toBe('go.mod');
    expect(serverFor('go.work').language).toBe('go.work');
    expect(serverFor('go.mod').server).toBe(serverFor('a.go').server);
    expect(serverFor('a.mod')).toBe(null);
    expect(serverFor('go.sum')).toBe(null);
    expect(serverFor('.clangd').server).toBe(serverFor('a.c').server);
    expect(serverFor('a.clangd')).toBe(null);
    expect(serverFor('pom.xml').server).toBe(serverFor('a.java').server);
    expect(serverFor('a.xml')).toBe(null);
    expect(serverFor('build.sbt').server).toBe(serverFor('a.scala').server);
    expect(serverFor('a.txt')).toBe(null);
    // Or by what it says runs it, if it has no extension.
    expect(serverFor('install', '#!/usr/bin/env bash\n').language).toBe('shellscript');
    expect(serverFor('a.txt', '#!/bin/sh\n')).toBe(null);
    expect(serverFor('install', '#!/usr/bin/env python\n# sh\n')).toBe(null);
});

it('does not take a template for YAML', () => {
    const templates = [
        '{{- if .Values.a }}\na: 1\n{{- end }}\n', 'a:\n  {{- range .b }}\n', '{{/* a */}}\n',
        'a: {{ .Release.Name }}-b\n', 'a: {{ include "b" . }}\n', 'a: {{ $.Values.b }}\n',
    ];
    for (const text of templates) {
        expect(serverFor('a.yaml', text)).withContext(text).toBe(null);
    }

    const others = ['a: ${{ github.ref }}\n', '# As {{ .Values.a }}\na: 1\n', 'a: "{{ b }}"\n', 'a: >\n  {{ states(b) }}\n'];
    for (const text of others) {
        expect(serverFor('a.yaml', text)?.language).withContext(text).toBe('yaml');
    }
});

describe('what is defined in a library', () => {
    let directory;
    let client;
    const place = { line: 0, column: 0 };

    beforeEach(() => {
        directory = GLib.Dir.make_tmp('lsc-XXXXXX');
        client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'library'], '/project', {}, () => { },
            {
                sources: {
                    schemes: ['fake', 'other'],
                    request: (uri) => ['fake/text', { uri }],
                    read: (text) => ({ text, extension: 'java' }),
                    directory: `${directory}/in`,
                },
            });
        client.open('/project/a.java', 'java', 1, 'bad');
    });

    afterEach(() => {
        client.stop();
        removeTree(Gio.File.new_for_path(directory));
    });

    it('is kept in a file, where the server can find more', async () => {
        const [{ path }] = await client.findDefinitions('/project/a.java', place);
        expect(path).toBe(`${directory}/in/a.jar/in it/Thing.java`);
        expect(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
            .toBe('bad fake://contents/a.jar/in%20it/Thing.class?a=/b');
        expect(client.keeps(path)).toBe(true);

        client.open(path, 'java', 1, 'bad');
        const [other] = await client.findDefinitions(path, place);
        expect(other.path).toBe(`${directory}/in/a.jar/in/Other.java`);
    });

    it('is kept without the path of the library', async () => {
        const [{ path }] = await client.findDefinitions('/project/a.java', { line: 2, column: 0 });
        expect(path).toBe(`${directory}/in/b.jar/in/Thing.kt`);
    });

    it('is not kept anywhere else, whatever the server calls it', async () => {
        expect(await client.findDefinitions('/project/a.java', { line: 1, column: 0 })).toEqual([]);
        expect(GLib.file_test(`${directory}/in`, GLib.FileTest.EXISTS)).toBe(false);
    });
});

it('has clangd look for headers where most projects keep them', async () => {
    const { server: { project } } = serverFor('a.cc');
    const paths = ['/p/src/a.cc', '/p/include/a/a.h', '/p/include/b.h', '/p/src/c.h'];
    // None of these is there to be read.
    const folder = GLib.Dir.make_tmp('lsc-XXXXXX');
    const { compilationDatabaseChanges: commands } = await project.options(paths, folder, ['none.c']);
    removeTree(Gio.File.new_for_path(folder));
    expect(Object.keys(commands)).toEqual(['/p/src/a.cc']);
    expect(commands['/p/src/a.cc'].compilationCommand).toEqual(['clang', '-I/p/include', '/p/src/a.cc']);
});

it('only the server that made a file to read is asked of it', async () => {
    const started = [];
    const api = problemApi((server) => {
        started.push(server.command[0]);
        return null;
    }, () => null);
    await api.openDocument('/project', `${SOURCES}/kotlin/a.jar/Thing.java`, 1, '');
    expect(await api.findsDefinitions(`${SOURCES}/kotlin/a.jar/Thing.java`)).toBe(false);
    expect(started).toEqual([]);
    await api.openDocument('/project', '/project/Thing.java', 1, '');
    expect(started).toEqual(['jdtls']);
});

it('reads what Kotlin has of a library by the language it is in', () => {
    expect(kotlinSources.read({ code: 'a', language: 'java' })).toEqual({ text: 'a', extension: 'java' });
    expect(kotlinSources.read({ code: 'a', language: 'kotlin' })).toEqual({ text: 'a', extension: 'kt' });
    expect(kotlinSources.read().text).toBe(undefined);
});

it('a server that says when it is ready is asked for nothing until then', async () => {
    const methods = [];
    const client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'late'], '/project', {}, () => { }, {
        onNotification: (method) => methods.push(method),
        isReady: (method) => method === 'fake/ready',
    });

    try {
        client.open('/project/a.ts', 'typescript', 1, 'bad');
        const found = await client.findUsages('/project/a.ts', { line: 0, column: 0 });
        expect(methods).toContain('fake/ready');
        expect(found.length).toBe(1);
    }
    finally {
        client.stop();
    }
});

it('can say that a change is in place of everything', async () => {
    const start = async (needsRange) => {
        let client;

        try {
            return await new Promise((resolve) => {
                client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'range'], '/project', {}, () => { }, {
                    onNotification: (method, range) => method === 'fake/changed' && resolve(range),
                    needsRange,
                });
                client.open('/project/a.rb', 'ruby', 1, 'one\né😀');
                client.change('/project/a.rb', 2, 'two');
            });
        }
        finally {
            client.stop();
        }
    };
    expect(await start(true)).toEqual({ start: { line: 0, character: 0 }, end: { line: 1, character: 3 } });
    expect(await start(false)).toBe(undefined);
});

it('knows when Ruby has read the whole project', () => {
    const says = (token, kind) => rubyContainer.isReady('$/progress', { token, value: { kind } });
    expect(says('indexing-progress', 'report')).toBe(false);
    expect(says('other', 'end')).toBe(false);
    expect(rubyContainer.isReady('window/logMessage')).toBe(false);
    expect(says('indexing-progress', 'end')).toBe(true);
});

it('knows when Scala has read the whole project, if there is one', () => {
    const { isReady, saysReady } = scalaContainer;
    const status = { statusType: 'module', show: true };
    expect(isReady('metals/status', { ...status, text: 'root' })).toBe(true);
    expect(isReady('metals/status', { ...status, text: 'importing...' })).toBe(false);
    expect(isReady('metals/status', { ...status, text: '', show: false })).toBe(false);
    expect(isReady('metals/syncModes')).toBe(false);
    expect(saysReady({ packages: '/nowhere' })).toBe(false);
});

it('has the user\'s own Ruby server run nothing of the project\'s', () => {
    expect(rubyCommand('/bin/ruby-lsp', '/a b')).toEqual(['env', '--chdir=/a b', 'BUNDLE_GEMFILE=/dev/null', '/bin/ruby-lsp']);
});

it('waits for a server to take in a change before asking of it, if it has to', async () => {
    let client;

    try {
        const problems = await new Promise((resolve) => {
            client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'behind'], '/project', {},
                (path, version, found) => version === 2 && resolve(found), { late: true });
            client.open('/project/a.rb', 'ruby', 1, 'bad');
            client.change('/project/a.rb', 2, 'good');
        });
        expect(problems).toEqual([]);
    }
    finally {
        client.stop();
    }
});

it('a server has the files it is lent only while they are of use, unless they are opened', async () => {
    const client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'every'], '/project', {}, () => { });
    const names = async () => (await client.request('fake/names')).result;
    const lent = ['a.ts', 'b.ts', 'c.ts'].map((name) => ({ path: `/project/${name}`, language: 'typescript', text: 'bad' }));

    try {
        client.open('/project/a.ts', 'typescript', 1, 'bad');
        expect(await client.lend(lent, async () => {
            expect(await client.lend(lent, names)).toBe('a.ts,b.ts,c.ts');
            // The other still has need of them.
            expect(await names()).toBe('a.ts,b.ts,c.ts');
            client.open('/project/c.ts', 'typescript', 1, 'bad');

            return 'done';
        })).toBe('done');
        expect(await names()).toBe('a.ts,c.ts');
        expect(client.has('/project/b.ts')).toBe(false);
    }
    finally {
        client.stop();
    }
});

describe('what a project is built by, if a server reads it from disk', () => {
    let folder;
    let path;
    let client;
    let news;
    let tell;
    let forgotten;

    const write = (text) => GLib.file_set_contents(path, text);

    const start = (forget) => {
        client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'build'], folder, {},
            (of, version, problems) => {
                news.push([GLib.path_get_basename(of), version, problems.map(({ start: { line } }) => line)]);
                tell?.();
            }, { builds: {
                names: ['build.fake'],
                changed: (uri) => ['fake/built', { uri }],
                known: (diagnostics) => diagnostics.filter(({ range }) => range.start.line !== 2),
                forget,
            } });
    };

    // The next that it says.
    const next = async () => {
        while (!news.length) {
            await new Promise((resolve) => { tell = resolve; });
        }

        return news.shift();
    };

    beforeEach(() => {
        folder = GLib.Dir.make_tmp('lsc-XXXXXX');
        path = `${folder}/build.fake`;
        news = [];
        tell = null;
        forgotten = 0;
        write('bad');
    });

    afterEach(() => {
        client.stop();
        removeTree(Gio.File.new_for_path(folder));
    });

    it('has what was found before it was open, and then whenever it is saved', async () => {
        start(() => { forgotten++; });
        // It has said so by when it answers.
        await client.request('fake/names');
        expect(news).toEqual([]);
        client.open(path, 'xml', 1, 'bad');
        expect(await next()).toEqual(['build.fake', 1, [0]]);

        // What is not saved cannot be known of.
        client.change(path, 2, 'good');
        expect((await client.request('fake/names')).result).toBe('');
        expect(news).toEqual([]);

        write('good');
        client.save(path);
        expect(await next()).toEqual(['build.fake', 2, []]);
        expect(forgotten).toBe(1);

        // Only some are known to be so.
        write('good\nbad\nbad');
        client.change(path, 3, 'good\nbad\nbad');
        client.save(path);
        expect(await next()).toEqual(['build.fake', 3, [1]]);
    });

    it('is not read again if it was saved as it was, or the project is not known', async () => {
        start(() => { forgotten++; });
        client.open(path, 'xml', 1, 'bad');
        await next();
        client.save(path);
        await client.request('fake/names');
        expect(news).toEqual([]);
        expect(forgotten).toBe(0);
        client.stop();

        start(undefined);
        client.open(path, 'xml', 1, 'bad');
        await next();
        client.change(path, 2, 'good');
        client.save(path);
        await client.request('fake/names');
        expect(news).toEqual([]);
    });
});

it('a server is not started for what a project is built by alone', async () => {
    const started = [];
    const api = problemApi((server) => {
        started.push(server.command[0]);
        return null;
    }, () => null);

    for (const path of ['/project/pom.xml', '/project/build.sbt']) {
        await api.openDocument('/project', path, 1, '', true);
        expect(await api.findsUsages(path)).toBe(false);
        expect(await api.serverOffer(path)).toBe(null);
    }

    expect(started).toEqual([]);
});

it('does not take what Maven cannot get without the network to be wrong', () => {
    const messages = (...all) => javaBuilds.known(all.map((message) => ({ message }))).map(({ message }) => message);
    const mojo = 'Failed to execute mojo a:b:1';
    expect(messages('Offline / Missing artifact a:b:jar:1', mojo, 'Project build error: c')).toEqual(['Project build error: c']);
    expect(messages('Missing artifact a:b:jar:1', mojo)).toEqual(['Missing artifact a:b:jar:1', mojo]);
});

describe('settings that a server only reads from disk', () => {
    const path = '/project/.fake';
    let client;
    let news;
    let tell;

    const trials = () => {
        const directory = Gio.File.new_for_path(TRIALS);
        if (!directory.query_exists(null)) return [];

        return [...directory.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)]
            .map((info) => info.get_name());
    };

    // The lines of what is wrong in a version, which there has to be word of.
    const linesIn = async (version) => {
        for (;;) {
            const found = news.find((each) => each.version === version);
            if (found) return found.problems.map(({ start }) => start.line);

            await new Promise((resolve) => { tell = resolve; });
        }
    };

    beforeEach(() => {
        news = [];
        tell = null;
        client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'beside'], '/project', {},
            (of, version, problems) => {
                news.push({ path: of, version, problems });
                tell?.();
            }, { besides: { '.fake': { name: 'empty.c', language: 'c' } } });
    });

    afterEach(() => client.stop());

    it('have what is wrong in them found as they change, though they are not saved', async () => {
        const before = trials();
        client.open(path, 'yaml', 1, 'bad');
        expect(await linesIn(1)).toEqual([0]);
        client.change(path, 2, 'good');
        expect(await linesIn(2)).toEqual([]);
        client.change(path, 3, 'good\nbad');
        expect(await linesIn(3)).toEqual([1]);
        client.save(path);

        // It is not told of them, and nothing is left of what it was given. That is taken back
        // once it has said all that it has to, as it has by when it first answers.
        await client.request('fake/names');
        expect((await client.request('fake/names')).result).toBe('');
        expect(news.every((each) => each.path === path)).toBe(true);
        expect(trials()).toEqual(before);
    });

    it('leave nothing if the server stops first', () => {
        const before = trials();
        client.open(path, 'yaml', 1, 'bad');
        expect(trials().length).toBe(before.length + 1);
        client.stop();
        expect(trials()).toEqual(before);
    });
});

it('a server has the settings for each file before it is told of that', async () => {
    const news = new Map();
    let tell = null;
    const kindOf = (path) => ({ kind: path.split('.')[1] });
    const client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'settings'], '/project', {},
        (path, version, problems) => {
            news.set(`${path} ${version}`, problems.length);
            tell?.();
        }, { configuration: kindOf('.none'), configurationFor: kindOf });

    const countIn = async (path, version) => {
        while (!news.has(`${path} ${version}`)) {
            await new Promise((resolve) => { tell = resolve; });
        }

        return news.get(`${path} ${version}`);
    };

    try {
        // These wait for it to start, and then for each other.
        client.open('/project/a.one', 'scala', 1, 'bad');
        client.open('/project/a.two', 'scala', 1, 'bad');
        client.change('/project/a.one', 2, 'bad');
        expect(await countIn('/project/a.one', 1)).toBe(1);
        expect(await countIn('/project/a.two', 1)).toBe(1);
        expect(await countIn('/project/a.one', 2)).toBe(1);

        client.change('/project/a.two', 2, 'bad');
        client.change('/project/a.two', 3, 'good');
        client.change('/project/a.one', 3, 'bad');
        expect(await countIn('/project/a.two', 2)).toBe(1);
        expect(await countIn('/project/a.two', 3)).toBe(0);
        expect(await countIn('/project/a.one', 3)).toBe(1);
    }
    finally {
        client.stop();
    }
});

it('a server is told its settings, and can have some of the project elsewhere', async () => {
    const client = new LanguageClient([GLib.find_program_in_path('gjs'), '-m', SERVER, 'moved'], '/project', {}, () => { },
        { configuration: { fake: { a: 1 } }, moved: { from: '/project/made', to: '/cache/made' } });

    try {
        client.open('/project/a.scala', 'scala', 1, 'bad');
        // It asks for the settings once it has started.
        await client.findsDefinitions();
        let path;

        for (let tries = 0; tries < 20 && path !== '/cache/made/Thing'; tries++) {
            [{ path }] = await client.findDefinitions('/project/a.scala', { line: 0, column: 0 });
        }

        expect(path).toBe('/cache/made/Thing');
        client.open(path, 'scala', 1, 'bad');
        const [again] = await client.findDefinitions(path, { line: 0, column: 0 });
        expect(again.path).toBe('/cache/made/Thing');
    }
    finally {
        client.stop();
    }
});

describe('finding problems', () => {
    const path = '/project/a (1).c';
    let api;
    let started;

    const use = (mode) => {
        api = problemApi(async () => {
            started++;

            return mode && [GLib.find_program_in_path('gjs'), '-m', SERVER, mode];
        });
    };

    const bad = (line, column) => ({
        start: { line, column },
        end: { line, column: column + 3 },
        severity: 'error',
        message: 'Bad ü',
        source: 'fake',
    });

    // The next for a version, as those before may be told of or not.
    const problemsOf = async (version) => {
        for (;;) {
            const found = (await api.nextProblems()).find((news) => news.version === version);

            if (found) {
                expect(found.path).toBe(path);
                return found.problems;
            }
        }
    };

    beforeEach(() => { started = 0; });

    afterEach(() => api.stopServers());

    for (const mode of ['push', 'pull']) {
        it(`gives those in a file as it changes, if the server is to ${mode} them`, async () => {
            use(mode);
            api.openDocument('/project', path, 1, 'ü bad\n');
            api.changeDocument(path, 2, 'ü\nbad\n');
            const [problem, ...others] = await problemsOf(2);
            expect({ ...problem, message: 'Bad ü' }).toEqual(bad(1, 0));
            expect(others).toEqual([]);

            api.changeDocument(path, 3, 'good\n');
            expect(await problemsOf(3)).toEqual([]);
            api.changeDocument(path, 4, ' bad\n');
            expect(await problemsOf(4)).toEqual([bad(0, 1)]);
        });
    }

    it('starts a server once, and asks again of a file that is open', async () => {
        use('pull');
        api.openDocument('/project', path, 1, 'bad');
        expect((await problemsOf(1)).length).toBe(1);
        api.openDocument('/project', path, 1, 'bad');
        expect((await problemsOf(1)).length).toBe(1);
        expect(started).toBe(1);
    });

    it('does not offer definitions where the server would fail to find them', async () => {
        use('pull');
        await api.openDocument('/project', '/project/a.go', 1, 'bad');
        await api.openDocument('/project', '/project/go.mod', 1, 'bad');
        expect(await api.findsDefinitions('/project/a.go')).toBe(true);
        expect(await api.findsDefinitions('/project/go.mod')).toBe(false);
        expect(await api.findsUsages('/project/go.mod')).toBe(true);
        expect(started).toBe(1);
    });

    it('takes back what a server said if it fails', async () => {
        use('die');
        api.openDocument('/project', path, 1, 'bad');
        expect((await problemsOf(1)).length).toBe(1);
        api.changeDocument(path, 2, 'die');
        expect(await problemsOf(2)).toEqual([]);
        await api.changeDocument(path, 3, 'bad');
    });

    it('survives a server that exits at once', async () => {
        use('gone');
        api.openDocument('/project', path, 1, 'x'.repeat(1_000_000));
        expect(await problemsOf(1)).toEqual([]);
    });

    it('starts again after stopping, with nothing left from before', async () => {
        use('push');
        api.openDocument('/project', path, 1, 'bad');
        await problemsOf(1);
        api.stopServers();
        api.openDocument('/project', path, 7, 'good');
        const news = await api.nextProblems();
        expect(news).toEqual([{ path, version: 7, problems: [] }]);
        expect(started).toBe(2);
    });

    it('does nothing if there is no server', async () => {
        use(null);
        await api.openDocument('/project', path, 1, 'bad');
        await api.changeDocument(path, 2, 'bad');
        await api.saveDocument(path);
        await api.openDocument('/project', '/project/a.txt', 1, 'bad');
        expect(started).toBe(1);
    });

    it('starts a server in a container if it is to, and tells of it', async () => {
        const argv = [GLib.find_program_in_path('gjs'), '-m', SERVER, 'push'];
        api = problemApi(() => fail('looked for another'), async (server, folder, tell) => {
            tell(`for ${folder}`);

            return { argv, options: {} };
        });
        api.openDocument('/project', path, 1, 'bad');
        expect(await api.nextNotices()).toEqual(['for /project']);
        expect((await problemsOf(1)).length).toBe(1);
    });

    describe('offering to download a server', () => {
        const python = '/project/a.py';
        let agreed;
        let contain;

        const open = (opened, mayOffer = true) => api.openDocument('/project', opened, 1, '', mayOffer);

        beforeEach(() => {
            agreed = [];
            contain = async () => null;
            api = problemApi(async (server, folder, get) => {
                await get();
                return null;
            }, (...args) => contain(...args), {
                get: async (server, user) => {
                    const answer = await user.agrees();
                    agreed.push([server.name, answer]);

                    return answer;
                },
            });
        });

        afterEach(() => api.stopServers());

        it('is done for each language, until the user answers', async () => {
            const opened = [open(path), open(python)];
            expect(await api.serverOffer(path)).toBe('C and C++');
            expect(await api.serverOffer(python)).toBe('Python');
            expect(await api.serverOffer('/project/b.c')).toBe('C and C++');

            api.answerServerOffer(python, true);
            await opened[1];
            expect(agreed).toEqual([['Python', true]]);
            expect(await api.serverOffer(python)).toBe(null);
            expect(await api.serverOffer(path)).toBe('C and C++');
        });

        it('is done again once the user goes to such a file, if they declined', async () => {
            const opened = open(path);
            await api.serverOffer(path);
            api.answerServerOffer(path, false);
            await opened;
            expect(await api.serverOffer(path)).toBe(null);

            // It was only refreshed.
            await open(path, false);
            expect(await api.serverOffer(path)).toBe(null);

            open('/project/b.c');
            expect(await api.serverOffer('/project/b.c')).toBe('C and C++');
        });

        it('is not done if nothing is missing, or there is no server', async () => {
            api = problemApi(async () => null, async () => null);
            open(path);
            expect(await api.serverOffer(path)).toBe(null);
            expect(await api.serverOffer('/project/a.txt')).toBe(null);
        });

        it('is done once for a server and its container', async () => {
            const answers = [];
            contain = async (server, folder, tell, get, agrees) => {
                answers.push(await get(), await agrees());
                return null;
            };
            const opened = open('/project/a.rs');
            expect(await api.serverOffer('/project/a.rs')).toBe('Rust');
            api.answerServerOffer('/project/a.rs', true);
            await opened;
            expect(answers).toEqual([true, true]);
        });

        it('ends once the folder is closed', async () => {
            const opened = open(path);
            await api.serverOffer(path);
            api.stopServers();
            await opened;
            expect(agreed).toEqual([['C and C++', false]]);
            expect(await api.serverOffer(path)).toBe(null);
        });
    });

    it('finds usages, in the text as it is changed, if the server can', async () => {
        use('pull');
        api.openDocument('/project', path, 1, 'bad\n');
        expect(await api.findsUsages(path)).toBe(true);
        api.changeDocument(path, 2, 'one\n bad\n');
        expect(await api.findUsages('/project', path, 1, 1)).toEqual({
            files: [{
                name: 'a (1).c',
                snippets: [{
                    line: 1,
                    lines: ['one', ' bad'],
                    matches: [{ line: 2, column: 1, length: 3, shownAt: 1 }],
                }],
            }],
            more: false,
        });
        await expectAsync(api.findUsages('/project', path, 0, 0)).toBeRejectedWithError('Nothing there');
    });

    it('finds no usages if the server cannot, or there is none', async () => {
        use('push');
        api.openDocument('/project', path, 1, 'bad');
        expect(await api.findsUsages(path)).toBe(false);
        expect(await api.findsUsages('/project/a.txt')).toBe(false);
        await expectAsync(api.findUsages('/project', '/project/a.txt', 0, 0)).toBeRejected();

        use('gone');
        api.openDocument('/project', path, 1, 'bad');
        expect(await api.findsUsages(path)).toBe(false);
    });

    it('finds definitions, in whichever form the server gives them', async () => {
        use('pull');
        api.openDocument('/project', path, 1, 'one\n bad\nbad\n');
        expect(await api.findsDefinitions(path)).toBe(true);
        expect(await api.findDefinitions('/project', path, 0, 0)).toEqual({ files: [], more: false });

        for (const line of [1, 2]) {
            const { files } = await api.findDefinitions('/project', path, line, 1);
            expect(files.map(({ name }) => name)).toEqual(['a (1).c']);
            expect(files[0].snippets.flatMap(({ matches }) => matches))
                .toEqual([{ line: 2, column: 1, length: 3, shownAt: 1 }]);
        }
    });

    it('finds no definitions if the server cannot, or there is none', async () => {
        use('push');
        api.openDocument('/project', path, 1, 'bad');
        expect(await api.findsDefinitions(path)).toBe(false);
        expect(await api.findsDefinitions('/project/a.txt')).toBe(false);
        await expectAsync(api.findDefinitions('/project', '/project/a.txt', 0, 0)).toBeRejected();
    });

    it('finds types, if the server can', async () => {
        use('pull');
        api.openDocument('/project', path, 1, 'bad\nbad\n');
        expect(await api.findsTypes(path)).toBe(true);
        expect(await api.findType(path, 0, 2)).toBe('int at2');
        expect(await api.findType(path, 1, 0)).toBe(null);

        use('push');
        api.openDocument('/project', path, 1, 'bad');
        expect(await api.findsTypes(path)).toBe(false);
        expect(await api.findsTypes('/project/a.txt')).toBe(false);
        await expectAsync(api.findType('/project/a.txt', 0, 0)).toBeRejected();
    });

    describe('in a folder of JavaScript', () => {
        let root;
        let folder;

        beforeEach(() => {
            root = GLib.Dir.make_tmp('lsc-XXXXXX');
            folder = `${root}/project`;
            GLib.mkdir(folder, 0o700);
        });

        afterEach(() => removeTree(Gio.File.new_for_path(root)));

        const given = async () => {
            use('list');
            api.openDocument(folder, `${folder}/a.js`, 1, 'bad');
            const [{ path: told, problems }, ...others] = await api.nextProblems();
            expect(told).toBe(`${folder}/a.js`);
            expect(others).toEqual([]);

            return problems[0].message;
        };

        it('has the server take in all of it, without writing there', async () => {
            expect(await given()).toBe('jsconfig.json,a.js');
            expect(GLib.file_test(`${folder}/jsconfig.json`, GLib.FileTest.EXISTS)).toBe(false);
        });

        it('finds usages in files that are not open', async () => {
            use('every');
            GLib.file_set_contents(`${folder}/b.test.js`, '\nbad');
            GLib.file_set_contents(`${folder}/c.js`, 'good');
            await api.openDocument(folder, `${folder}/a.js`, 1, 'bad');
            const { files } = await api.findUsages(folder, `${folder}/a.js`, 0, 0);
            expect(files.map(({ name }) => name)).toEqual(['a.js', 'b.test.js']);
        });

        for (const name of ['project/jsconfig.json', 'project/tsconfig.json', 'tsconfig.json']) {
            it(`leaves that to ${name}, if there is one`, async () => {
                GLib.file_set_contents(`${root}/${name}`, '{}');
                expect(await given()).toBe('a.js');
            });
        }
    });

    it('answers a page that has gone when another asks', async () => {
        use('push');
        const first = api.nextProblems();
        const second = api.nextProblems();
        expect(await first).toEqual([]);
        api.openDocument('/project', path, 1, 'bad');
        expect((await second).length).toBe(1);
    });
});
