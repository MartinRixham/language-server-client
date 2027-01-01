import './fake-frontend.js';
import { Editor } from '../src/frontend/editor.js';

describe('the editor', () => {
    let editor;
    let a;
    let b;
    let saver;

    const fakeFile = (path, modified = false) => ({
        path, modified, shown: false, calls: [],
        focus() { this.calls.push('focus'); },
        undo() { this.calls.push('undo'); },
        redo() { this.calls.push('redo'); },
    });

    beforeEach(() => {
        saver = {
            calls: [],
            openFolder(folder) { this.calls.push(['openFolder', folder]); },
            edited(files) { this.calls.push(['edited', [...files]]); },
            async flush(files) { this.calls.push(['flush', [...files]]); },
            async save(file) { this.calls.push(['save', file]); },
            async settle(files) {
                this.calls.push(['settle', [...files]]);

                return false;
            },
        };
        editor = new Editor(saver);
        a = fakeFile('/project/src/a.js');
        b = fakeFile('/project/src-b.js', true);
        editor.add(a);
        editor.add(b);
    });

    it('shows one file at a time, and acts on that one', () => {
        editor.undo();
        editor.show(a);
        editor.show(b);
        expect([a.shown, b.shown]).toEqual([false, true]);
        expect(editor.current).toBe(b);
        expect(editor.hint).toBe('');

        editor.focus();
        editor.undo();
        editor.redo();
        expect(a.calls).toEqual([]);
        expect(b.calls).toEqual(['focus', 'undo', 'redo']);
    });

    it('finds files by path, by directory, and by whether they are modified', () => {
        expect(editor.find('/project/src/a.js')).toBe(a);
        expect(editor.find('/project/src')).toBeUndefined();
        expect(editor.filesIn('/project/src')).toEqual([a]);
        expect(editor.filesIn('/project/src-b.js')).toEqual([b]);
        expect(editor.modifiedFiles).toEqual([b]);
    });

    it('has its open files saved', async () => {
        editor.edited();
        await editor.flush();
        expect(await editor.settle()).toBe(false);
        expect(saver.calls).toEqual([['edited', [a, b]], ['flush', [a, b]], ['settle', [a, b]]]);
    });

    it('has only the file that is shown saved when asked to', async () => {
        await editor.save();
        expect(saver.calls).toEqual([]);

        editor.show(b);
        await editor.save();
        expect(saver.calls).toEqual([['save', b]]);
    });

    it('closes its files and asks for another once a folder is opened', () => {
        const folder = { repository: true };
        editor.show(a);
        editor.openFolder(folder);
        expect(saver.calls).toEqual([['openFolder', folder]]);
        expect(editor.openFiles.length).toBe(0);
        expect(editor.current).toBe(null);
        expect(a.shown).toBe(false);
        expect(editor.hint).toBe('Choose a file to edit');
    });
});
