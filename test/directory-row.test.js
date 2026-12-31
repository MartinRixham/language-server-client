import './fake-frontend.js';
import { FakeElement } from './fake-element.js';
import { DirectoryRow } from '../src/frontend/directory-row.js';

const entry = { name: 'src', path: '/project/src', directory: true };

it('a directory row starts unselected, unmodified and closed', () => {
    const row = new DirectoryRow(entry, 1);
    expect([row.name, row.path, row.depth]).toEqual([entry.name, entry.path, 1]);
    expect([row.selected, row.modified, row.expanded]).toEqual([false, false, false]);
});

it('a directory row has a folder icon and an arrow', async () => {
    const element = new FakeElement();
    await new DirectoryRow(entry, 0).row().init(element);

    expect(element.querySelector('.name').textContent).toBe('src');
    expect(element.querySelector('.icon').innerHTML).toBe('places/folder-symbolic.svg');
    expect(element.querySelector('.arrow').innerHTML).toBe('ui/pan-end-symbolic.svg');
});

it('a directory row shows its Git status', () => {
    const row = new DirectoryRow(entry, 0);
    const element = new FakeElement();
    row.status = 'untracked';
    row.row().update(element);
    expect([element.dataset.status, element.title]).toEqual(['untracked', 'src (untracked)']);
});

it('a directory row shows its state, and stops showing it', () => {
    const row = new DirectoryRow(entry, 0);
    const element = new FakeElement();
    const shown = () => {
        row.row().update(element);

        return [[...element.classes], element.attributes];
    };

    const plain = [[], { tabindex: '-1', 'aria-selected': 'false', 'aria-expanded': 'false' }];
    expect(shown()).toEqual(plain);

    row.expanded = true;
    expect(shown()).toEqual([['expanded'], { tabindex: '-1', 'aria-selected': 'false', 'aria-expanded': 'true' }]);
    row.expanded = false;

    row.selected = true;
    expect(shown()).toEqual([[], { tabindex: '-1', 'aria-selected': 'true', 'aria-expanded': 'false' }]);
    row.selected = false;

    row.modified = true;
    expect(shown()).toEqual([['modified'], { tabindex: '-1', 'aria-selected': 'false', 'aria-expanded': 'false' }]);
    row.modified = false;

    expect(shown()).toEqual(plain);
});
