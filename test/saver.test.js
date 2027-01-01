import './fake-frontend.js';
import { Saver } from '../src/frontend/saver.js';

describe('the saver', () => {
    let original;
    let timer;
    let asked;
    let answer;
    let files;
    let toasts;
    let saved;
    let errors;
    let saver;

    // What file.save(overwrite) does is up to `save`.
    const modifiedFile = (name, save = async () => true) => {
        const file = {
            name,
            modified: true,
            async save(overwrite) {
                const done = await save(overwrite);
                file.modified = !done;

                return done;
            },
        };
        files.push(file);

        return file;
    };

    const fail = async () => { throw new Error('No room'); };

    beforeEach(() => {
        original = { app: globalThis.app, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
        timer = null;
        globalThis.setTimeout = (callback) => { timer = callback; };
        globalThis.clearTimeout = () => { timer = null; };
        asked = [];
        answer = 'cancel';
        globalThis.app = {
            dialogs: {
                alert: async ({ body }) => {
                    // The names come after a line of text and an empty one.
                    asked.push(body.split('\n').slice(2));

                    return answer;
                },
            },
        };
        files = [];
        toasts = { shown: [], addToast(title, button, action) { this.shown.push({ title, action }); } };
        saved = [];
        errors = [];
        saver = new Saver(toasts, (file, overwritten) => saved.push([file.name, overwritten]),
            (error, name) => errors.push([name, error.message]));
    });

    afterEach(() => { Object.assign(globalThis, original); });

    it('saves every change once the user stops typing, in a repository', async () => {
        saver.openFolder({ repository: true });
        modifiedFile('a');
        modifiedFile('b');
        saver.edited(files);
        expect(saved).toEqual([]);

        await timer();
        expect(saved).toEqual([['a', false], ['b', false]]);
    });

    it('saves nothing by itself outside a repository', async () => {
        saver.openFolder({ repository: false });
        modifiedFile('a');
        saver.edited(files);
        expect(timer).toBe(null);

        await saver.flush(files);
        expect(saved).toEqual([]);
    });

    it('forgets what was to save itself when another folder is opened', () => {
        saver.openFolder({ repository: true });
        modifiedFile('a');
        saver.edited(files);
        saver.openFolder({ repository: true });
        expect(timer).toBe(null);
    });

    it('says only once that a file cannot save itself, but always if asked to', async () => {
        saver.openFolder({ repository: true });
        const file = modifiedFile('a', fail);
        await saver.flush(files);
        await saver.flush(files);
        expect(errors).toEqual([['a', 'No room']]);

        await saver.save(file);
        expect(errors.length).toBe(2);
    });

    it('overwrites what has changed on disk only if told to', async () => {
        const file = modifiedFile('a', async (overwrite) => overwrite);
        await saver.save(file);
        expect(saved).toEqual([]);
        expect(toasts.shown[0].title).toBe('a has changed on disk');

        await toasts.shown[0].action();
        expect(saved).toEqual([['a', true]]);
    });

    describe('settling changes', () => {
        it('asks nothing if there are none', async () => {
            expect(await saver.settle(files)).toBe(true);
            expect(asked).toEqual([]);
        });

        it('does as the user answers', async () => {
            modifiedFile('a');
            expect(await saver.settle(files)).toBe(false);

            answer = 'discard';
            expect(await saver.settle(files)).toBe(true);
            expect(saved).toEqual([]);

            answer = 'save';
            expect(await saver.settle(files)).toBe(true);
            expect(saved).toEqual([['a', false]]);
        });

        it('is not done if one could not be saved', async () => {
            modifiedFile('a', fail);
            modifiedFile('b');
            answer = 'save';
            expect(await saver.settle(files)).toBe(false);
            expect(saved).toEqual([['b', false]]);
        });

        it('asks only about what could not save itself', async () => {
            saver.openFolder({ repository: true });
            modifiedFile('a');
            expect(await saver.settle(files)).toBe(true);

            modifiedFile('b', fail);
            modifiedFile('c');
            expect(await saver.settle(files)).toBe(false);
            expect(asked).toEqual([['b']]);
        });

        it('asks once at a time', async () => {
            modifiedFile('a');
            answer = 'discard';
            const first = saver.settle(files);
            expect(await saver.settle(files)).toBe(false);
            expect(await first).toBe(true);
            expect(asked.length).toBe(1);
        });
    });
});
