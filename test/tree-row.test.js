import Gio from 'gi://Gio';

import { FakeElement } from './fake-element.js';
import { TreeRow } from '../src/frontend/tree-row.js';

const frontend = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('../src/frontend');

globalThis.app = { api: { call: async (name, argument) => (name === 'icon' ? argument : null) } };
globalThis.fetch = async (file) => ({
    text: async () => new TextDecoder().decode(frontend.resolve_relative_path(file).load_contents(null)[1]),
});

const fileEntry = { name: 'a <b>.js', path: '/project/a <b>.js', directory: false };
const directoryEntry = { name: 'src', path: '/project/src', directory: true };

it('a tree row starts closed, unselected, unmodified and out of the tab order', () => {
    const { name, path, directory, depth, expanded, selected, modified, tabStop } = new TreeRow(fileEntry, 2);
    expect({ name, path, directory }).toEqual(fileEntry);
    expect({ depth, expanded, selected, modified, tabStop }).toEqual(
        { depth: 2, expanded: false, selected: false, modified: false, tabStop: false });
});

it('a file\'s tree row shows its name as text, and an icon but no arrow', async () => {
    const element = new FakeElement();
    await new TreeRow(fileEntry, 0).row().init(element);

    expect(element.title).toBe('a <b>.js');
    expect(element.querySelector('.name').textContent).toBe('a <b>.js');
    expect(element.querySelector('.name').innerHTML).toBe('');
    expect(element.querySelector('.icon').innerHTML).toBe('mimetypes/text-x-generic-symbolic.svg');
    expect(element.querySelector('.arrow').innerHTML).toBe('');
});

it('a directory\'s tree row has a folder icon and an arrow', async () => {
    const element = new FakeElement();
    await new TreeRow(directoryEntry, 0).row().init(element);

    expect(element.querySelector('.name').textContent).toBe('src');
    expect(element.querySelector('.icon').innerHTML).toBe('places/folder-symbolic.svg');
    expect(element.querySelector('.arrow').innerHTML).toBe('ui/pan-end-symbolic.svg');
});

it('a tree row is indented by its depth, and its level counts from one', async () => {
    const element = new FakeElement();
    await new TreeRow(fileEntry, 2).row().init(element);

    expect(element.properties['--depth']).toBe(2);
    expect(element.attributes['aria-level']).toBe('3');
});

it('a tree row shows its state, and stops showing it', () => {
    const row = new TreeRow(directoryEntry, 0);
    const element = new FakeElement();
    const shown = () => {
        row.row().update(element);

        return [[...element.classes], element.attributes, element.tabIndex];
    };

    const plain = [[], { 'aria-selected': 'false', 'aria-expanded': 'false' }, -1];
    expect(shown()).toEqual(plain);

    row.expanded = true;
    expect(shown()).toEqual([['expanded'], { 'aria-selected': 'false', 'aria-expanded': 'true' }, -1]);
    row.expanded = false;

    row.selected = true;
    expect(shown()).toEqual([[], { 'aria-selected': 'true', 'aria-expanded': 'false' }, -1]);
    row.selected = false;

    row.modified = true;
    expect(shown()).toEqual([['modified'], { 'aria-selected': 'false', 'aria-expanded': 'false' }, -1]);
    row.modified = false;

    row.tabStop = true;
    expect(shown()).toEqual([[], { 'aria-selected': 'false', 'aria-expanded': 'false' }, 0]);
    row.tabStop = false;

    expect(shown()).toEqual(plain);
});

it('a file\'s tree row is not marked as something to expand', () => {
    const element = new FakeElement();
    new TreeRow(fileEntry, 0).row().update(element);
    expect(element.attributes).toEqual({ 'aria-selected': 'false' });
});

it('a click activates the tree row', () => {
    let activated = 0;
    const row = new TreeRow(fileEntry, 0, () => activated++);
    expect(activated).toBe(0);
    row.row().click();
    expect(activated).toBe(1);
});

it('a tree row focuses its element, once it has one', async () => {
    const row = new TreeRow(fileEntry, 0);
    const element = new FakeElement();
    row.focus();

    await row.row().init(element);
    expect(element.focused).toBe(false);
    row.focus();
    expect(element.focused).toBe(true);
});
