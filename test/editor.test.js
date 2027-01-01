import './fake-frontend.js';
import { Editor } from '../src/frontend/editor.js';

describe('the editor', () => {
    let editor;
    let a;
    let b;

    const fakeFile = (path, modified = false) => ({
        path, modified, shown: false, calls: [],
        focus() { this.calls.push('focus'); },
        undo() { this.calls.push('undo'); },
        redo() { this.calls.push('redo'); },
    });

    beforeEach(() => {
        editor = new Editor();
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

    it('asks for a file once it is cleared', () => {
        editor.show(a);
        editor.clear();
        expect(editor.openFiles.length).toBe(0);
        expect(editor.current).toBe(null);
        expect(a.shown).toBe(false);
        expect(editor.hint).toBe('Choose a file to edit');
    });
});
