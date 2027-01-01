import './fake-frontend.js';
import { FakeElement } from './fake-element.js';
import { Layout } from '../src/frontend/layout.js';
import { Workspace } from '../src/frontend/workspace.js';

const project = { path: '/project', name: 'project' };
const other = { path: '/other', name: 'other' };

const file = (path) => ({ name: path.split('/').pop(), path, directory: false });

// Lets everything that is not waiting for a held call finish.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// A promise, and what settles it.
const hold = () => {
    const held = {};
    held.promise = new Promise((resolve, reject) => Object.assign(held, { resolve, reject }));

    return held;
};

describe('the workspace', () => {
    let originalApp;
    let api;
    let calls;
    let closed;

    // What the window is to ask before it closes, or null.
    let confirmClose;

    // The dialogs the user was shown, and what gives their answer.
    let questions;
    let answer;

    let header;
    let layout;
    let workspace;

    // Gives the page what it waits for from the language servers.
    let tell;

    // Tells the page that these paths have changed on disk.
    let change;

    // The arguments of each call of the launcher's function.
    const callsOf = (name) => calls.filter(([called]) => called === name).map(([, ...args]) => args);

    // The names of the files in each question of whether to save them.
    const askedToSave = () => questions.filter(({ heading }) => heading === 'Save Changes?')
        .map(({ body }) => body.split('\n').slice(2));

    const row = (path) => [...workspace.fileTree.treeRows].find((found) => found.path === path);

    const openFile = (path) => [...workspace.editor.openFiles].find((found) => found.path === path);

    const shownFiles = () => [...workspace.editor.openFiles].filter((found) => found.shown).map((found) => found.path);

    const toasts = () => [...layout.toasts.shown].map((toast) => toast.title);

    const open = async (path) => {
        await workspace.open(path, file(path).name);

        return openFile(path);
    };

    // Binds the file to a page, as Datum would, and returns its textarea.
    const bind = async (opened) => {
        const page = new FakeElement();
        await opened.onBind(page);
        const source = page.querySelector('.source');
        source.closest = () => page;
        opened.source().init(source);

        return source;
    };

    const type = async (opened, text) => {
        const source = await bind(opened);
        source.value = text;
        opened.source().events.input({}, source);
    };

    // Closes the window as Prakriti does, which asks first if it is to.
    const close = async () => {
        if (!confirmClose || await confirmClose()) {
            closed++;
        }
    };

    beforeEach(() => {
        originalApp = globalThis.app;
        calls = [];
        closed = 0;
        confirmClose = null;
        questions = [];
        answer = async () => 'cancel';

        api = {
            lastFolder: async () => project,
            chooseFolder: async () => other,
            folderAt: async (path) => [project, other].find((folder) => folder.path === path) ?? null,
            keepFolder: async () => { },
            gitStatus: async () => [],
            gitVersions: async () => null,
            watchFolder: async () => { },
            nextChanges: () => {
                const next = hold();
                change = (...paths) => next.resolve(paths);

                return next.promise;
            },
            listDirectory: async (path) => [file(`${path}/a.txt`), file(`${path}/b.txt`)],
            readFile: async (path) => ({ text: `text of ${path}`, etag: 'read' }),
            writeFile: async () => ({ etag: 'written' }),
            openDocument: async () => { },
            changeDocument: async () => { },
            saveDocument: async () => { },
            findsUsages: async () => true,
            findUsages: async () => ({ files: [], more: false }),
            findsDefinitions: async () => true,
            findDefinitions: async () => ({ files: [], more: false }),
            findsTypes: async () => true,
            findType: async () => 'let text: <T>',
            stopServers: async () => { },
            serverOffer: async () => null,
            nextProblems: () => {
                const next = hold();
                tell = next.resolve;

                return next.promise;
            },
        };

        globalThis.app = {
            api: {
                call: async (name, ...args) => {
                    calls.push([name, ...args]);

                    return api[name](...args);
                },
            },
            dialogs: {
                alert: (question) => {
                    questions.push(question);

                    return answer();
                },
            },
            win: { confirmClose: (callback) => { confirmClose = callback; } },
        };

        header = {
            show: (name, modified) => { header.shown = [name, modified]; },
            showTrail: (...trail) => { header.trail = trail; },
        };
        layout = new Layout();
        workspace = new Workspace(header, layout);
    });

    afterEach(() => {
        // Their timers would outlive the test.
        layout.toasts.dismissAll();
        globalThis.app = originalApp;
    });

    describe('going to a place in a file', () => {
        const place = { line: 1, column: 5, length: 2 };
        const selection = (source) => [source.selectionStart, source.selectionEnd];

        beforeEach(() => workspace.restore());

        it('selects it', async () => {
            const source = await bind(await open('/project/a.txt'));
            expect(await workspace.open('/project/a.txt', 'a.txt', place)).toBe(true);
            expect(selection(source)).toEqual([5, 7]);
        });

        it('selects it once the file is on the page', async () => {
            await workspace.open('/project/a.txt', 'a.txt', place);
            const source = await bind(openFile('/project/a.txt'));
            expect(selection(source)).toEqual([5, 7]);
            expect(source.focused).toBe(true);
        });

        it('selects the nearest there is if the file is now shorter', async () => {
            const source = await bind(await open('/project/a.txt'));
            await workspace.open('/project/a.txt', 'a.txt', { line: 9, column: 50, length: 2 });
            expect(selection(source)).toEqual([source.value.length, source.value.length]);
        });

        it('says if the file could not be opened', async () => {
            api.readFile = async () => { throw new Error('Not a text file'); };
            expect(await workspace.open('/project/a.txt', 'a.txt', place)).toBe(false);
        });
    });

    describe('offering to download a language server', () => {
        const offered = () => workspace.editor.serverOffer.language;

        beforeEach(async () => {
            api.serverOffer = async (path) => (path.endsWith('a.txt') ? 'Text' : null);
            api.answerServerOffer = async () => { };
            await workspace.restore();
            await open('/project/a.txt');
            await settle();
        });

        it('is done for the file that is shown', async () => {
            expect(offered()).toBe('Text');
            await open('/project/b.txt');
            expect(offered()).toBe('');
            await open('/project/a.txt');
            await settle();
            expect(offered()).toBe('Text');
            expect(questions).toEqual([]);
        });

        for (const [button, agreed] of [['install', true], ['cancel', false]]) {
            it(`ends with ${button}, until such a file is opened again`, async () => {
                workspace.editor.serverOffer[button].activate();
                expect(offered()).toBe('');
                expect(callsOf('answerServerOffer')).toEqual([['/project/a.txt', agreed]]);

                // The window getting the focus is not that.
                await workspace.refresh();
                expect(offered()).toBe('');
                expect(callsOf('openDocument').map((args) => args.at(-1))).toEqual([true, false]);
                await open('/project/a.txt');
                await settle();
                expect(offered()).toBe('Text');
            });
        }

        it('is not done once the user has gone elsewhere', async () => {
            const held = hold();
            api.serverOffer = (path) => (path.endsWith('a.txt') ? held.promise : null);
            await open('/project/b.txt');
            await open('/project/a.txt');
            await open('/project/b.txt');
            held.resolve('Text');
            await settle();
            expect(offered()).toBe('');
        });

        it('ends with the folder', async () => {
            await workspace.chooseFolder();
            expect(offered()).toBe('');
        });
    });

    it('keeps the selection and scroll position of a file taken off the page and put back', async () => {
        await workspace.restore();
        const opened = await open('/project/a.txt');
        const before = await bind(opened);
        before.setSelectionRange(3, 6);
        before.scrollTop = 40;
        opened.source().events.scroll({}, before);
        before.isConnected = false;

        const after = await bind(opened);
        expect([after.selectionStart, after.selectionEnd, after.scrollTop]).toEqual([3, 6, 40]);
        // The search bar may have it.
        expect(after.focused).toBe(false);

        after.isConnected = false;
        layout.main.focus();
        expect((await bind(opened)).focused).toBe(true);
    });

    describe('opening a folder', () => {
        it('asks for a folder until there is one, then for a file', async () => {
            expect(workspace.editor.message().text()).toBe('Open a folder to start editing');
            expect(workspace.editor.message().visible()).toBe(true);

            await workspace.restore();
            expect(workspace.editor.message().text()).toBe('Choose a file to edit');

            await open('/project/a.txt');
            expect(workspace.editor.message().visible()).toBe(false);
        });

        it('restores the last folder', async () => {
            await workspace.restore();
            expect(workspace.fileTree.folder).toBe('project');
            expect(row('/project/a.txt')).toBeDefined();
        });

        it('restores nothing if there was no last folder', async () => {
            api.lastFolder = async () => null;
            await workspace.restore();
            expect(workspace.fileTree.folder).toBe('');
            expect(callsOf('listDirectory')).toEqual([]);
        });

        it('closes the files of the folder before', async () => {
            await workspace.restore();
            await open('/project/a.txt');
            await workspace.chooseFolder();

            expect(workspace.fileTree.folder).toBe('other');
            expect(workspace.editor.openFiles.length).toBe(0);
            expect(workspace.editor.hint).toBe('Choose a file to edit');
            expect(header.shown).toEqual([undefined, false]);
        });

        it('changes nothing if no folder is chosen', async () => {
            await workspace.restore();
            await open('/project/a.txt');
            api.chooseFolder = async () => null;
            await workspace.chooseFolder();

            expect(workspace.fileTree.folder).toBe('project');
            expect(shownFiles()).toEqual(['/project/a.txt']);
        });

        it('reports a failure to choose a folder', async () => {
            api.chooseFolder = async () => { throw new Error('No portal'); };
            await workspace.chooseFolder();
            expect(toasts()).toEqual(['No portal']);
        });

        it('reports a folder that cannot be read', async () => {
            api.listDirectory = async () => { throw new Error('Permission denied'); };
            await workspace.restore();
            expect(toasts()).toEqual(['Permission denied']);
        });

        it('keeps the folder if the user cancels over unsaved changes', async () => {
            await workspace.restore();
            await type(await open('/project/a.txt'), 'changed');
            await workspace.chooseFolder();

            expect(askedToSave()).toEqual([['a.txt']]);
            expect(workspace.fileTree.folder).toBe('project');
            expect(openFile('/project/a.txt').modified).toBe(true);
        });

        it('loses unsaved changes if the user discards them', async () => {
            await workspace.restore();
            await type(await open('/project/a.txt'), 'changed');
            answer = async () => 'discard';
            await workspace.chooseFolder();

            expect(workspace.fileTree.folder).toBe('other');
            expect(callsOf('writeFile')).toEqual([]);
            expect(confirmClose).toBeNull();
        });
    });

    describe('opening what the app is given', () => {
        const outside = file('/elsewhere/c.txt');

        it('opens a folder in place of the one that is open, and keeps it for next time', async () => {
            await workspace.restore();
            await open('/project/a.txt');
            await workspace.openFiles([other]);

            expect(workspace.fileTree.folder).toBe('other');
            expect(workspace.editor.openFiles.length).toBe(0);
            expect(callsOf('keepFolder')).toEqual([['/other']]);
        });

        it('opens a file from elsewhere without changing the folder', async () => {
            await workspace.restore();
            await open('/project/a.txt');
            await workspace.openFiles([outside]);

            expect(workspace.fileTree.folder).toBe('project');
            expect(shownFiles()).toEqual(['/elsewhere/c.txt']);
            expect(openFile('/project/a.txt')).toBeDefined();
        });

        it('opens a file when there is no folder, without a language server', async () => {
            await workspace.openFiles([outside]);
            await settle();

            expect(shownFiles()).toEqual(['/elsewhere/c.txt']);
            expect(workspace.editor.message().visible()).toBe(false);
            expect(callsOf('openDocument')).toEqual([]);
        });

        it('opens a folder before the files given with it', async () => {
            await workspace.restore();
            await workspace.openFiles([file('/other/a.txt'), other, file('/other/b.txt')]);

            expect(workspace.fileTree.folder).toBe('other');
            expect([...workspace.editor.openFiles].map(({ path }) => path)).toEqual(['/other/a.txt', '/other/b.txt']);
            expect(shownFiles()).toEqual(['/other/b.txt']);
        });

        it('leaves the files of the folder open if it is given again', async () => {
            await workspace.restore();
            await open('/project/a.txt');
            await workspace.openFiles([project]);
            expect(shownFiles()).toEqual(['/project/a.txt']);
        });

        it('keeps the folder if the user cancels over unsaved changes', async () => {
            await workspace.restore();
            await type(await open('/project/a.txt'), 'changed');
            await workspace.openFiles([other]);

            expect(workspace.fileTree.folder).toBe('project');
            expect(openFile('/project/a.txt').modified).toBe(true);
            expect(callsOf('keepFolder')).toEqual([]);
        });

        it('says what it cannot open', async () => {
            await workspace.restore();
            await workspace.openFiles([{ path: null, name: 'far.txt' }, project, other]);
            expect(layout.toasts.shown.length).toBeGreaterThan(0);
            expect(toasts()).toEqual(['far.txt: Not on this computer']);
            layout.toasts.shown[0].dismiss();
            expect(toasts()).toEqual(['Only one folder can be open at a time']);
        });
    });

    describe('opening a file', () => {
        beforeEach(() => workspace.restore());

        it('shows it, and selects it in the tree', async () => {
            await open('/project/a.txt');
            expect(shownFiles()).toEqual(['/project/a.txt']);
            expect(header.shown).toEqual(['a.txt', false]);
            expect(row('/project/a.txt').selected).toBe(true);
        });

        it('opens a file clicked in the tree', async () => {
            row('/project/b.txt').row().click();
            await settle();
            expect(shownFiles()).toEqual(['/project/b.txt']);
        });

        it('focuses it once it has an element', async () => {
            const source = await bind(await open('/project/a.txt'));
            expect(source.focused).toBe(true);
        });

        it('keeps the others open, with their changes, and reads each once', async () => {
            const a = await open('/project/a.txt');
            await type(a, 'changed');
            await open('/project/b.txt');
            expect(shownFiles()).toEqual(['/project/b.txt']);
            expect(header.shown).toEqual(['b.txt', false]);

            expect(await open('/project/a.txt')).toBe(a);
            expect(shownFiles()).toEqual(['/project/a.txt']);
            expect(header.shown).toEqual(['a.txt', true]);
            expect(workspace.editor.openFiles.length).toBe(2);
            expect(callsOf('readFile')).toEqual([['/project/a.txt'], ['/project/b.txt']]);
        });

        it('reports one that cannot be read, and leaves the current one', async () => {
            await open('/project/a.txt');
            api.readFile = async () => { throw new Error('Not a text file'); };
            await open('/project/b.txt');

            expect(toasts()).toEqual(['b.txt: Not a text file']);
            expect(shownFiles()).toEqual(['/project/a.txt']);
            expect(workspace.editor.openFiles.length).toBe(1);
        });

        it('shows the file chosen last, though another loads after it', async () => {
            const slow = hold();
            const { readFile } = api;
            api.readFile = (path) => (path === '/project/a.txt' ? slow.promise : readFile(path));

            const opening = open('/project/a.txt');
            await open('/project/b.txt');
            slow.resolve({ text: 'late', etag: 'read' });
            await opening;

            expect(shownFiles()).toEqual(['/project/b.txt']);
            expect(openFile('/project/a.txt')).toBeUndefined();
        });

        it('drops a file that is loading when another folder is opened', async () => {
            const slow = hold();
            api.readFile = () => slow.promise;

            const opening = open('/project/a.txt');
            await workspace.chooseFolder();
            slow.resolve({ text: 'late', etag: 'read' });
            await opening;

            expect(workspace.editor.openFiles.length).toBe(0);
        });

        it('opens a file once if it is chosen again while it loads', async () => {
            const reads = [];
            api.readFile = () => {
                reads.push(hold());

                return reads.at(-1).promise;
            };

            const opening = [open('/project/a.txt'), open('/project/a.txt')];
            expect(reads.length).toBe(2);
            reads.forEach((read) => read.resolve({ text: 'text', etag: 'read' }));
            await Promise.all(opening);

            expect(workspace.editor.openFiles.length).toBe(1);
            expect(shownFiles()).toEqual(['/project/a.txt']);
        });
    });

    describe('changing and saving', () => {
        let a;

        beforeEach(async () => {
            await workspace.restore();
            a = await open('/project/a.txt');
        });

        it('marks a changed file in the header and the tree, and has the window ask before it closes', async () => {
            await type(a, 'changed');
            expect(header.shown).toEqual(['a.txt', true]);
            expect(row(a.path).modified).toBe(true);
            expect(confirmClose).not.toBeNull();
        });

        it('unmarks it when the change is undone', async () => {
            await type(a, 'changed');
            await type(a, 'text of /project/a.txt');
            expect(header.shown).toEqual(['a.txt', false]);
            expect(row(a.path).modified).toBe(false);
            expect(confirmClose).toBeNull();
        });

        it('saves the current file', async () => {
            await type(a, 'changed');
            await workspace.save();
            expect(callsOf('writeFile')).toEqual([[a.path, 'changed\n', 'read']]);
            expect(header.shown).toEqual(['a.txt', false]);
            expect(row(a.path).modified).toBe(false);
            expect(confirmClose).toBeNull();
        });

        it('leaves the other files\' changes unsaved', async () => {
            await type(a, 'changed');
            const b = await open('/project/b.txt');
            await type(b, 'changed too');
            await workspace.save();

            expect(callsOf('writeFile').map(([path]) => path)).toEqual([b.path]);
            expect(a.modified).toBe(true);
            expect(confirmClose).not.toBeNull();
        });

        it('leaves the header alone when a file that is not shown is saved', async () => {
            await type(a, 'changed');
            const written = hold();
            api.writeFile = () => written.promise;

            const saving = workspace.save();
            await open('/project/b.txt');
            written.resolve({ etag: 'written' });
            await saving;

            expect(row(a.path).modified).toBe(false);
            expect(header.shown).toEqual(['b.txt', false]);
        });

        it('looks again at what has changed in Git', async () => {
            api.gitStatus = async () => [{ path: a.path, status: 'modified' }];
            await type(a, 'changed');
            expect(row(a.path).status).toBe(null);

            await workspace.save();
            await settle();
            expect(row(a.path).status).toBe('modified');
        });

        it('writes nothing if there is no change, or no file', async () => {
            await workspace.save();
            await new Workspace(header, new Layout()).save();
            expect(callsOf('writeFile')).toEqual([]);
        });

        it('reports a failure to save, and keeps the change', async () => {
            await type(a, 'changed');
            api.writeFile = async () => { throw new Error('Disk full'); };
            await workspace.save();
            expect(toasts()).toEqual(['a.txt: Disk full']);
            expect(a.modified).toBe(true);
        });

        it('overwrites a file that has changed on disk only if told to', async () => {
            await type(a, 'changed');
            api.writeFile = async (path, text, etag) => (etag === null ? { etag: 'written' } : { conflict: true });
            await workspace.save();

            const [toast] = layout.toasts.shown;
            expect([toast.title, toast.buttonLabel]).toEqual(['a.txt has changed on disk', 'Overwrite']);
            expect(toast.timeout).toBe(0);
            expect(a.modified).toBe(true);

            toast.activate();
            await settle();
            expect(callsOf('writeFile').at(-1)).toEqual([a.path, 'changed\n', null]);
            expect(a.modified).toBe(false);
            expect(toasts()).toEqual([]);
        });
    });

    describe('the Git status of lines', () => {
        const page = (source) => source.closest('.page').querySelector('.line-status').innerHTML;

        beforeEach(async () => {
            api.readFile = async () => ({ text: 'one\r\ntwo\r\n', etag: 'read' });
            api.gitVersions = async () => ({ head: 'one\ntwo\n', index: 'one\ntwo\n', conflicted: false });
            await workspace.restore();
        });

        it('shows as the user types, before saving', async () => {
            const a = await open('/project/a.txt');
            const source = await bind(a);
            expect(page(source)).not.toContain('modified');

            source.value = 'one\n2';
            a.source().events.input({}, source);
            expect(page(source)).toBe('<div data-status=""> </div><div data-status="modified"> </div>');

            source.value = 'one\ntwo';
            a.source().events.input({}, source);
            expect(page(source)).not.toContain('modified');
        });

        it('follows Git, and ignores an answer that comes late', async () => {
            const source = await bind(await open('/project/a.txt'));
            const slow = hold();
            api.gitVersions = () => slow.promise;
            workspace.refresh();
            api.gitVersions = async () => ({ head: '', index: 'one\ntwo\n', conflicted: false });
            workspace.refresh();
            await settle();
            slow.resolve(null);
            await settle();
            expect(page(source)).toBe('<div data-status="staged"> \n </div>');
        });

        it('is of the file shown, looked at again when it is', async () => {
            await open('/project/a.txt');
            await open('/project/b.txt');
            workspace.back();
            expect(callsOf('gitVersions')).toEqual([['/project/a.txt'], ['/project/b.txt'], ['/project/a.txt']]);
        });
    });

    describe('the problems that a language server finds', () => {
        const path = '/project/a.txt';
        const problem = {
            start: { line: 0, column: 0 }, end: { line: 0, column: 4 }, severity: 'error', message: 'No such thing',
        };
        const marked = (text) => `<span data-severity="error" data-problems="0">${text}</span>`;
        let opened;
        let source;
        let html;

        const edit = (text) => {
            source.value = text;
            opened.source().events.input({}, source);
        };

        beforeEach(async () => {
            await workspace.restore();
            opened = await open(path);
            source = await bind(opened);
            html = () => source.closest().querySelector('.problems').innerHTML;
        });

        it('are underlined, and in a tooltip', async () => {
            expect(callsOf('openDocument')).toEqual([['/project', path, 1, 'text of /project/a.txt\n', true]]);
            tell([{ path, version: 1, problems: [problem] }, { path: '/project/other', version: 1, problems: [] }]);
            await settle();
            expect(html()).toBe(`${marked('text')} of /project/a.txt\n`);
            expect(row(path).problem).toBe('error');

            source.closest().querySelectorAll = () => [{
                dataset: { problems: '0' },
                getClientRects: () => [{ left: 10, right: 20, top: 10, bottom: 20 }],
            }];
            opened.canFindTypes = false;
            const tip = source.closest().querySelector('.tip');
            tip.parentElement = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) };
            jasmine.clock().install();

            try {
                opened.source().events.mousemove({ clientX: 15, clientY: 15, buttons: 0 }, source);
                jasmine.clock().tick(1000);
                expect([tip.hidden, tip.innerHTML]).toEqual([false, '<div class="problem" data-severity="error">No such thing</div>']);
                opened.source().events.mousemove({ clientX: 25, clientY: 15, buttons: 0 }, source);
                expect(tip.hidden).toBe(true);
            }
            finally {
                jasmine.clock().uninstall();
            }

            tell([{ path, version: 1, problems: [] }]);
            await settle();
            expect(html()).toBe('');
            expect(row(path).problem).toBe(null);
        });

        it('move as the user types, and are looked for again on saving', async () => {
            tell([{ path, version: 1, problems: [problem] }]);
            await settle();
            edit('my text of /project/a.txt');
            const moved = `my ${marked('text')} of /project/a.txt\n`;
            expect(html()).toBe(moved);
            // It has not been told of the change yet.
            tell([{ path, version: 1, problems: [problem] }]);
            await settle();
            expect(html()).toBe(moved);

            await workspace.save();
            expect(callsOf('changeDocument')).toEqual([[path, 2, 'my text of /project/a.txt\n']]);
            expect(callsOf('saveDocument')).toEqual([[path]]);

            tell([{ path, version: 1, problems: [] }]);
            await settle();
            expect(html()).toBe(moved);
            tell([{ path, version: 2, problems: [problem] }]);
            await settle();
            expect(html()).toBe(`${marked('my t')}ext of /project/a.txt\n`);
        });

        it('are still shown after some that cannot be', async () => {
            tell([{}]);
            await settle();
            tell([{ path, version: 1, problems: [problem] }]);
            await settle();
            expect(html()).toBe(`${marked('text')} of /project/a.txt\n`);
        });

        it('are forgotten with the folder', async () => {
            const stops = callsOf('stopServers').length;
            await workspace.chooseFolder();
            await open('/other/a.txt');
            expect(callsOf('stopServers').length).toBe(stops + 1);
            expect(callsOf('openDocument').at(-1).slice(0, 3)).toEqual(['/other', '/other/a.txt', 1]);
        });
    });

    describe('finding usages and definitions', () => {
        const path = '/project/a.txt';
        let menu;
        let listeners;
        let opened;
        let source;

        // Right-clicks with this selected, and returns whether WebKit's own menu
        // would open.
        const rightClick = (start, end = start) => {
            let prevented = false;
            menu = null;
            source.setSelectionRange(start, end);
            opened.source().events.contextmenu({
                clientX: 1, clientY: 2, preventDefault: () => { prevented = true; },
            }, source);

            return !prevented;
        };

        const choose = (value) => listeners.forEach((listener) =>
            listener({ detail: { id: 'context-menu', type: 'activate', value } }));

        beforeEach(async () => {
            globalThis.document = {
                documentElement: {
                    dataset: {}, style: { getPropertyValue: () => '' }, classList: { contains: () => false },
                },
            };
            window.webkit = { messageHandlers: { appPopup: { postMessage: (message) => { menu = message; } } } };
            // The menu listens only once, for as long as the page is there.
            listeners = window.popupListeners ??= [];
            window.addEventListener = (_, listener) => listeners.push(listener);

            await workspace.restore();
            opened = await open(path);
            source = await bind(opened);
            await settle();
        });

        afterEach(() => {
            delete globalThis.document;
            delete window.webkit;
            delete window.addEventListener;
        });

        it('has its type shown where the pointer rests, for the text as it is', async () => {
            // Each character is 10 wide, and each line 20 high.
            document.createRange = () => ({
                setStart(node, offset) { this.start = offset; },
                setEnd(node, offset) { this.end = offset; },
                getBoundingClientRect() { return { left: this.start * 10, right: this.end * 10, top: 0, bottom: 20 }; },
            });
            source.value = 'my text';
            opened.source().events.input({}, source);
            const tip = source.closest().querySelector('.tip');
            Object.assign(tip, { offsetWidth: 50, offsetHeight: 20, parentElement: {
                getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
            } });
            tip.hidden = true;
            jasmine.clock().install();

            try {
                opened.source().events.mousemove({ clientX: 45, clientY: 5, buttons: 0 }, source);
                jasmine.clock().tick(1000);
            }
            finally {
                jasmine.clock().uninstall();
            }

            await settle();
            expect(callsOf('changeDocument').at(-1)).toEqual([path, 2, 'my text\n']);
            expect(callsOf('findType')).toEqual([[path, 0, 3]]);
            expect(tip.hidden).toBe(false);
            expect(tip.innerHTML).toBe('<pre class="declaration">let text: &lt;T&gt;</pre>');
            opened.source().events.keydown({ key: 'a' }, source);
            expect(tip.hidden).toBe(true);
        });

        it('is in the menu of a symbol, with what WebKit has there', () => {
            expect(rightClick(1)).toBe(false);
            expect(menu.data.sections).toEqual([['Go to Definition', 'Find Usages'], ['Paste'], ['Select All']]);
            expect(rightClick(0, 4)).toBe(false);
            expect(menu.data.sections[1]).toEqual(['Cut', 'Copy', 'Paste', 'Delete']);
        });

        it('cuts what was selected, though letting go of the button cleared that', () => {
            let cut = null;
            document.execCommand = (name) => { cut = [name, source.selectionStart, source.selectionEnd]; };
            rightClick(0, 4);
            source.setSelectionRange(2, 2);
            choose([1, 0]);
            expect(cut).toEqual(['cut', 0, 4]);
        });

        it('leaves WebKit its menu if there is no symbol, or no server', () => {
            expect(rightClick(0, 7)).toBe(true);
            opened.canFindDefinitions = false;
            expect(rightClick(1)).toBe(false);
            expect(menu.data.sections[0]).toEqual(['Find Usages']);
            opened.canFindUsages = false;
            menu = null;
            expect(rightClick(1)).toBe(true);
            expect(menu).toBe(null);
        });

        it('shows them for the text as it is, until one is opened', async () => {
            const match = { line: 1, column: 5, length: 2, shownAt: 5 };
            api.findUsages = async () => ({
                files: [{ name: 'b.txt', snippets: [{ line: 1, lines: ['text of'], matches: [match] }] }],
                more: false,
            });
            source.value = 'my text';
            opened.source().events.input({}, source);
            rightClick(4);
            choose([0, 1]);
            expect(layout.main).toBe(workspace.usages);
            expect(workspace.usages.title).toBe('Usages of text');
            await settle();

            const names = calls.map(([name]) => name);
            expect(names.indexOf('changeDocument')).toBeLessThan(names.indexOf('findUsages'));
            expect(callsOf('findUsages')).toEqual([['/project', path, 0, 3]]);

            workspace.undo();
            expect(source.value).toBe('my text');

            const button = { dataset: { index: 0 } };
            workspace.usages.snippets.list().events.click({ target: { closest: () => button }, detail: 0 });
            await settle();
            expect(shownFiles()).toEqual(['/project/b.txt']);
            expect(layout.main).toBe(workspace.editor);
        });

        it('puts back the file tree and editor in place of anything else', () => {
            layout.sidebar = {};
            layout.main = workspace.usages;
            workspace.showEditor();
            expect(layout.sidebar).toBe(workspace.fileTree);
            expect(layout.main).toBe(workspace.editor);
        });

        it('goes back to the file when they are closed', async () => {
            rightClick(1);
            choose([0, 1]);
            await settle();
            source.focused = false;
            workspace.usages.snippets.list().events.keydown({ key: 'Escape', preventDefault() { } });
            expect(layout.main).toBe(workspace.editor);
            expect(source.focused).toBe(true);
        });

        const definedAt = (...places) => {
            api.findDefinitions = async () => ({
                files: places.map(([name, line, column, length]) => ({
                    name,
                    snippets: [{ line, lines: [''], matches: [{ line, column, length, shownAt: column }] }],
                })),
                more: false,
            });
        };

        const goToDefinition = async (start) => {
            rightClick(start);
            choose([0, 0]);
            await settle();
        };

        const selection = () => [source.selectionStart, source.selectionEnd];

        it('goes to a definition in the same file, and back to the symbol and forward', async () => {
            definedAt(['a.txt', 1, 8, 7]);
            source.scrollTop = 40;
            opened.source().events.scroll({}, source);
            await goToDefinition(1);
            expect(callsOf('findDefinitions')).toEqual([['/project', path, 0, 0]]);
            expect(selection()).toEqual([8, 15]);
            expect(header.trail).toEqual([true, false]);

            source.scrollTop = 90;
            opened.source().events.scroll({}, source);
            workspace.back();
            expect([...selection(), source.scrollTop]).toEqual([1, 1, 40]);
            expect(header.trail).toEqual([false, true]);

            workspace.forward();
            expect([...selection(), source.scrollTop]).toEqual([8, 15, 90]);
        });

        it('goes back to the symbol where editing has moved it', async () => {
            definedAt(['a.txt', 1, 8, 7]);
            await goToDefinition(6);
            source.value = `new ${source.value}`;
            opened.source().events.input({}, source);
            workspace.back();
            expect(selection()).toEqual([10, 10]);
        });

        it('goes to a definition in another file, even outside the folder, and back', async () => {
            definedAt(['/usr/include/b.h', 1, 2, 3]);
            await goToDefinition(6);
            expect(shownFiles()).toEqual(['/usr/include/b.h']);
            expect(header.shown).toEqual(['b.h', false]);

            workspace.back();
            expect(shownFiles()).toEqual([path]);
            expect(selection()).toEqual([6, 6]);
        });

        it('makes no step of going to where the user is', async () => {
            definedAt(['a.txt', 1, 0, 4]);
            await goToDefinition(1);
            expect(selection()).toEqual([0, 4]);
            expect(header.trail).toEqual([false, false]);
        });

        it('lists the definitions if there are many', async () => {
            definedAt(['a.txt', 1, 0, 4], ['b.txt', 1, 5, 2]);
            await goToDefinition(1);
            expect(layout.main).toBe(workspace.usages);
            expect(workspace.usages.title).toBe('Definitions of text');
            expect(shownFiles()).toEqual([path]);
        });

        it('says if there is no definition, or it could not be found', async () => {
            await goToDefinition(1);
            expect(toasts()).toEqual(['No definition of text found']);

            layout.toasts.dismissAll();
            api.findDefinitions = async () => { throw new Error('It has gone'); };
            await goToDefinition(1);
            expect(toasts()).toEqual(['It has gone']);
        });

        it('stays where the user has gone if the definition comes late', async () => {
            const slow = hold();
            api.findDefinitions = () => slow.promise;
            await goToDefinition(1);
            await open('/project/b.txt');
            slow.resolve({ files: [], more: false });
            await settle();
            expect(shownFiles()).toEqual(['/project/b.txt']);
            expect(toasts()).toEqual([]);
        });

        it('leaves what was searched for if the definition comes late', async () => {
            const slow = hold();
            const matches = {};
            api.findDefinitions = () => slow.promise;
            await goToDefinition(1);
            layout.main = matches;
            slow.resolve({ files: [], more: false });
            await settle();
            expect(layout.main).toBe(matches);
            expect(toasts()).toEqual([]);
        });
    });

    describe('the newline at the end of a file', () => {
        beforeEach(() => workspace.restore());

        const openText = async (text) => {
            api.readFile = async () => ({ text, etag: 'read' });

            return open('/project/a.txt');
        };

        const savedAs = async (opened, text) => {
            await type(opened, text);
            await workspace.save();

            return callsOf('writeFile').at(-1)[1];
        };

        it('is not shown as another line', async () => {
            const opened = await openText('one\ntwo\n');
            expect((await bind(opened)).value).toBe('one\ntwo');
            expect(opened.modified).toBe(false);
        });

        it('hides only one, so that empty lines at the end show', async () => {
            expect((await bind(await openText('one\n\n'))).value).toBe('one\n');
        });

        it('is put back on saving', async () => {
            expect(await savedAs(await openText('one\n'), 'two')).toBe('two\n');
        });

        it('is added on saving if there was none', async () => {
            const opened = await openText('one');
            expect(opened.modified).toBe(false);
            expect(await savedAs(opened, 'two')).toBe('two\n');
        });

        it('is like the other line ends', async () => {
            const opened = await openText('one\r\n');
            expect((await bind(opened)).value).toBe('one');
            expect(await savedAs(opened, 'one\ntwo')).toBe('one\r\ntwo\r\n');
        });

        it('is not added to an empty file', async () => {
            expect(await savedAs(await openText('one\n'), '')).toBe('');
        });
    });

    describe('undoing and redoing', () => {
        let a;
        let source;

        beforeEach(async () => {
            await workspace.restore();
            a = await open('/project/a.txt');
            source = await bind(a);
        });

        // As WebKit would, a character at a time, at the end.
        const press = (characters) => {
            const { events } = a.source();

            for (const data of characters) {
                const event = { inputType: 'insertText', data };
                source.setSelectionRange(source.value.length, source.value.length);
                events.beforeinput(event, source);
                source.value += data;
                source.setSelectionRange(source.value.length, source.value.length);
                events.input(event, source);
            }
        };

        it('undoes typing a word at a time, and redoes it', () => {
            const text = source.value;
            press(' one two');

            workspace.undo();
            expect(source.value).toBe(`${text} one `);
            workspace.undo();
            expect(source.value).toBe(`${text} `);
            workspace.undo();
            workspace.undo();
            expect(source.value).toBe(text);
            expect(source.focused).toBe(true);
            expect(a.modified).toBe(false);
            expect(header.shown).toEqual(['a.txt', false]);

            for (let i = 0; i < 4; i++) workspace.redo();
            expect(source.value).toBe(`${text} one two`);
            expect(a.modified).toBe(true);
        });

        it('saves the text as undone', async () => {
            const text = source.value;
            press('!');
            await workspace.save();
            workspace.undo();
            expect(a.modified).toBe(true);

            await workspace.save();
            expect(callsOf('writeFile').map(([, written]) => written)).toEqual([`${text}!\n`, `${text}\n`]);
        });

        it('undoes changes only to the file that is shown', async () => {
            press('!');
            const changed = source.value;
            await bind(await open('/project/b.txt'));
            workspace.undo();
            expect(source.value).toBe(changed);

            await open('/project/a.txt');
            workspace.undo();
            expect(a.modified).toBe(false);
        });

        it('undoes what an input method composed at once, and not while it does', () => {
            const text = source.value;
            const { events } = a.source();
            const compose = (data, inputType) => {
                events.beforeinput({ inputType }, source);
                source.value = text + data;
                source.setSelectionRange(source.value.length, source.value.length);
                events.input({ inputType, data }, source);
            };

            source.setSelectionRange(text.length, text.length);
            events.compositionstart({}, source);
            compose('´', 'insertCompositionText');
            workspace.undo();
            expect(source.value).toBe(`${text}´`);
            compose('é', 'insertFromComposition');
            events.compositionend({}, source);

            workspace.undo();
            expect(source.value).toBe(text);
        });

        it('undoes in place of WebKit', () => {
            const text = source.value;
            press('!');

            for (const [inputType, expected] of [['historyUndo', text], ['historyRedo', `${text}!`]]) {
                const event = { inputType, preventDefault: jasmine.createSpy() };
                a.source().events.beforeinput(event, source);
                expect(event.preventDefault).toHaveBeenCalled();
                expect(source.value).toBe(expected);
            }
        });

        it('does nothing if there is no file, or nothing to undo', () => {
            const { value } = source;
            workspace.undo();
            workspace.redo();
            expect(source.value).toBe(value);
            expect(() => new Workspace(header, new Layout()).undo()).not.toThrow();
        });
    });

    describe('in a Git repository', () => {
        let a;

        // Lets the calls that a timer began finish, without a timer.
        const flush = async () => {
            for (let i = 0; i < 50; i++) await null;
        };

        const pause = async (ms = 1000) => {
            jasmine.clock().tick(ms);
            await flush();
        };

        beforeEach(async () => {
            api.lastFolder = async () => ({ ...project, repository: true });
            await workspace.restore();
            a = await open('/project/a.txt');
            await bind(a);
            jasmine.clock().install();
        });

        afterEach(() => jasmine.clock().uninstall());

        it('saves changes once the user stops typing', async () => {
            await type(a, 'chang');
            await pause(900);
            await type(a, 'changed');
            await pause(900);
            expect(callsOf('writeFile')).toEqual([]);

            await pause(100);
            expect(callsOf('writeFile')).toEqual([[a.path, 'changed\n', 'read']]);
            expect(header.shown).toEqual(['a.txt', false]);
            expect(row(a.path).modified).toBe(false);
        });

        it('saves a file though another is shown', async () => {
            await type(a, 'changed');
            await open('/project/b.txt');
            await pause();
            expect(callsOf('writeFile')).toEqual([[a.path, 'changed\n', 'read']]);
        });

        it('leaves changes alone in a folder that is not one', async () => {
            await workspace.chooseFolder();
            await type(await open('/other/a.txt'), 'changed');
            await pause();
            expect(callsOf('writeFile')).toEqual([]);
        });

        it('does not overwrite a file that has changed on disk, and says so once', async () => {
            api.writeFile = async () => ({ conflict: true });
            await type(a, 'changed');
            await pause();
            await type(a, 'changed again');
            await pause();

            expect(callsOf('writeFile').map(([, , etag]) => etag)).toEqual(['read', 'read']);
            expect(toasts()).toEqual(['a.txt has changed on disk']);
            expect(a.modified).toBe(true);
        });

        it('tries again after a failure, and reports a later one', async () => {
            const { writeFile } = api;
            const fail = async () => { throw new Error('Disk full'); };
            for (const [text, write] of [['1', fail], ['2', fail], ['3', writeFile], ['4', fail]]) {
                api.writeFile = write;
                await type(a, text);
                await pause();
                expect(a.modified).toBe(write === fail);
            }

            // One toast shows at a time.
            for (const expected of [['a.txt: Disk full'], ['a.txt: Disk full'], []]) {
                expect(toasts()).toEqual(expected);
                layout.toasts.shown[0]?.dismiss();
            }
        });

        it('saves without asking before the window closes or the folder changes', async () => {
            await type(a, 'changed');
            await close();
            expect(closed).toBe(1);

            await type(a, 'changed again');
            await workspace.chooseFolder();
            expect(workspace.fileTree.folder).toBe('other');

            expect(callsOf('writeFile').map(([, text]) => text)).toEqual(['changed\n', 'changed again\n']);
            expect(askedToSave()).toEqual([]);
        });

        it('asks about a file that cannot be saved, and does not save it once discarded', async () => {
            api.writeFile = async () => { throw new Error('Disk full'); };
            answer = async () => 'discard';
            await type(a, 'changed');
            await close();
            await pause();

            expect(askedToSave()).toEqual([['a.txt']]);
            expect(callsOf('writeFile').length).toBe(1);
            expect(closed).toBe(1);
        });
    });

    describe('when something else changes what is on disk', () => {
        let a;
        let source;

        beforeEach(async () => {
            await workspace.restore();
            a = await open('/project/a.txt');
            source = await bind(a);
            await settle();
            api.readFile = async () => ({ text: 'theirs\n', etag: 'theirs' });
        });

        it('watches the folder that is open', async () => {
            await workspace.chooseFolder();
            expect(callsOf('watchFolder')).toEqual([['/project'], ['/other']]);
        });

        it('shows the new text of an open file, time after time', async () => {
            change(a.path);
            await settle();
            expect(source.value).toBe('theirs');
            expect(a.modified).toBe(false);

            api.readFile = async () => ({ text: 'again\n', etag: 'again' });
            change(a.path);
            await settle();
            expect(source.value).toBe('again');
            expect(callsOf('writeFile')).toEqual([]);
        });

        it('shows it when the directory the file is in was replaced', async () => {
            change('/project');
            await settle();
            expect(source.value).toBe('theirs');
        });

        it('reads only the open files that have changed', async () => {
            const { length } = callsOf('readFile');
            change('/project/b.txt');
            await settle();
            expect(callsOf('readFile').length).toBe(length);
        });

        it('keeps unsaved changes, and still finds the conflict on saving', async () => {
            await type(a, 'mine');
            change(a.path);
            await settle();
            expect(a.contents).toBe('mine\n');
            expect(a.modified).toBe(true);

            await workspace.save();
            expect(callsOf('writeFile')).toEqual([[a.path, 'mine\n', 'read']]);
        });

        it('keeps what the user types while the file is read', async () => {
            const read = hold();
            api.readFile = () => read.promise;
            change(a.path);
            await settle();
            source.value = 'mine';
            a.source().events.input({}, source);
            read.resolve({ text: 'theirs\n', etag: 'theirs' });
            await settle();
            expect(source.value).toBe('mine');
        });

        it('keeps the text of a file that is gone, and says nothing', async () => {
            api.readFile = async () => { throw new Error('gone'); };
            change(a.path);
            await settle();
            expect(source.value).toBe('text of /project/a.txt');
            expect(toasts()).toEqual([]);
        });

        it('shows the new text when the window gets the focus', async () => {
            await workspace.refresh();
            expect(source.value).toBe('theirs');
        });
    });

    describe('reverting', () => {
        let a;
        let source;

        beforeEach(async () => {
            answer = async () => 'revert';
            api.gitRevert = async () => {
                api.readFile = async () => ({ text: 'committed\n', etag: 'reverted' });
            };
            await workspace.restore();
            a = await open('/project/a.txt');
            source = await bind(a);
        });

        it('shows the reverted text in an open file, which can be undone', async () => {
            await workspace.revert('/project', 'project');
            expect(questions.map(({ heading }) => heading)).toEqual(['Revert Changes?']);
            expect(questions[0].body).toContain('“project”');
            expect(callsOf('gitRevert')).toEqual([['/project']]);
            expect(source.value).toBe('committed');
            expect(a.modified).toBe(false);

            workspace.undo();
            expect(source.value).toBe('text of /project/a.txt');
            await workspace.save();
            expect(callsOf('writeFile')).toEqual([[a.path, 'text of /project/a.txt\n', 'reverted']]);
        });

        it('discards unsaved changes to a file that git put back', async () => {
            source.value = 'changed';
            a.source().events.input({}, source);
            expect(a.modified).toBe(true);
            await workspace.revert(a.path, 'a.txt');
            expect(source.value).toBe('committed');
            expect(a.modified).toBe(false);
        });

        it('saves what is to save itself first, so it does not come back', async () => {
            api.lastFolder = async () => ({ ...project, repository: true });
            await workspace.restore();
            a = await open('/project/a.txt');
            await type(a, 'changed');
            await workspace.revert(a.path, 'a.txt');

            const names = calls.map(([name]) => name);
            expect(names.indexOf('writeFile')).toBeGreaterThan(-1);
            expect(names.indexOf('writeFile')).toBeLessThan(names.indexOf('gitRevert'));
            expect(a.modified).toBe(false);
        });

        it('leaves alone a file that did not change on disk, or is elsewhere', async () => {
            api.gitRevert = async () => { };
            await type(a, 'changed');
            await workspace.revert(a.path, 'a.txt');
            expect(a.modified).toBe(true);

            const { length } = callsOf('readFile');
            await workspace.revert('/project/a', 'a');
            expect(callsOf('readFile').length).toBe(length);
        });

        it('does nothing if the user cancels', async () => {
            answer = async () => 'cancel';
            await workspace.revert(a.path, 'a.txt');
            expect(callsOf('gitRevert')).toEqual([]);
        });

        it('reports a failure', async () => {
            api.gitRevert = async () => { throw new Error('index.lock exists'); };
            await workspace.revert(a.path, 'a.txt');
            expect(toasts()).toEqual(['a.txt: index.lock exists']);
        });
    });

    describe('going back and forward', () => {
        beforeEach(async () => {
            await workspace.restore();
            await open('/project/a.txt');
            await open('/project/b.txt');
        });

        it('shows the file viewed before, and then the one after', () => {
            expect(header.trail).toEqual([true, false]);

            workspace.back();
            expect(shownFiles()).toEqual(['/project/a.txt']);
            expect(header.shown).toEqual(['a.txt', false]);
            expect(header.trail).toEqual([false, true]);
            expect(row('/project/a.txt').selected).toBe(true);

            workspace.forward();
            expect(shownFiles()).toEqual(['/project/b.txt']);
            expect(header.trail).toEqual([true, false]);
        });

        it('stays at the file shown if there is none to go to', () => {
            workspace.forward();
            expect(shownFiles()).toEqual(['/project/b.txt']);
            workspace.back();
            workspace.back();
            expect(shownFiles()).toEqual(['/project/a.txt']);
        });

        it('leaves out a file that cannot be read', async () => {
            api.readFile = async () => { throw new Error('Not a text file'); };
            await open('/project/c.txt');
            workspace.back();
            expect(shownFiles()).toEqual(['/project/a.txt']);
        });

        it('drops a file that is still loading', async () => {
            const slow = hold();
            api.readFile = () => slow.promise;
            const opening = open('/project/c.txt');
            workspace.back();
            slow.resolve({ text: 'late', etag: 'read' });
            await opening;

            expect(shownFiles()).toEqual(['/project/a.txt']);
            expect(header.trail).toEqual([false, true]);
        });

        it('forgets the files of the folder before', async () => {
            await workspace.chooseFolder();
            expect(header.trail).toEqual([false, false]);
            workspace.back();
            expect(shownFiles()).toEqual([]);
        });
    });

    describe('closing', () => {
        let a;
        let b;

        beforeEach(async () => {
            await workspace.restore();
            a = await open('/project/a.txt');
            b = await open('/project/b.txt');
        });

        it('closes the window without asking if nothing has changed', async () => {
            await close();
            expect(askedToSave()).toEqual([]);
            expect(closed).toBe(1);
        });

        it('stays open if the user cancels', async () => {
            await type(a, 'changed');
            await close();
            expect(askedToSave()).toEqual([['a.txt']]);
            expect(callsOf('writeFile')).toEqual([]);
            expect(closed).toBe(0);
        });

        it('closes without saving if the user discards the changes', async () => {
            await type(a, 'changed');
            answer = async () => 'discard';
            await close();

            expect(callsOf('writeFile')).toEqual([]);
            expect(closed).toBe(1);
        });

        it('saves every changed file before it closes', async () => {
            await type(a, 'changed');
            await type(b, 'changed too');
            answer = async () => 'save';
            await close();

            expect(askedToSave()).toEqual([['a.txt', 'b.txt']]);
            expect(callsOf('writeFile').map(([path, text]) => [path, text]))
                .toEqual([[a.path, 'changed\n'], [b.path, 'changed too\n']]);
            expect(closed).toBe(1);
        });

        it('stays open if a file cannot be saved, but saves the rest', async () => {
            await type(a, 'changed');
            await type(b, 'changed too');
            answer = async () => 'save';
            api.writeFile = async (path) => (path === a.path ? { conflict: true } : { etag: 'written' });
            await close();

            expect([a.modified, b.modified]).toEqual([true, false]);
            expect(toasts()).toEqual(['a.txt has changed on disk']);
            expect(closed).toBe(0);
        });

        it('asks once at a time, and again after an answer', async () => {
            await type(a, 'changed');
            const held = hold();
            answer = () => held.promise;

            const closing = close();
            await close();
            expect(askedToSave().length).toBe(1);
            held.resolve('cancel');
            await closing;
            expect(closed).toBe(0);

            answer = async () => 'discard';
            await close();
            expect(askedToSave().length).toBe(2);
            expect(closed).toBe(1);
        });
    });
});
