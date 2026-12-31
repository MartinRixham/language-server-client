import GLib from 'gi://GLib';

import { serverFor } from '../src/launcher/language-servers.js';
import { problemApi } from '../src/launcher/problems.js';

const [SERVER] = GLib.filename_from_uri(GLib.uri_resolve_relative(
    import.meta.url, 'fake-language-server.js', GLib.UriFlags.NONE));

it('knows the server and language of a file by its name', () => {
    expect(serverFor('a.TS').language).toBe('typescript');
    expect(serverFor('a.h').server.command).toEqual(['clangd']);
    expect(serverFor('package.json').language).toBe('json');
    expect(serverFor('tsconfig.build.json').language).toBe('jsonc');
    expect(serverFor('constructor')).toBe(null);
    expect(serverFor('a.txt')).toBe(null);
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

    it('answers a page that has gone when another asks', async () => {
        use('push');
        const first = api.nextProblems();
        const second = api.nextProblems();
        expect(await first).toEqual([]);
        api.openDocument('/project', path, 1, 'bad');
        expect((await second).length).toBe(1);
    });
});
