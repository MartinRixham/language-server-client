import './fake-frontend.js';
import { FakeElement } from './fake-element.js';
import { FileRow } from '../src/frontend/file-row.js';

const entry = { name: 'a <b>.js', path: '/project/a <b>.js', directory: false };

it('a file row starts unselected and unmodified', () => {
    const row = new FileRow(entry, 2);
    expect([row.path, row.depth]).toEqual([entry.path, 2]);
    expect([row.selected, row.modified]).toEqual([false, false]);
});

it('a file row shows its name as text, and an icon but no arrow', async () => {
    const element = new FakeElement();
    await new FileRow(entry, 0).row().init(element);

    expect(element.querySelector('.name').textContent).toBe('a <b>.js');
    expect(element.querySelector('.name').innerHTML).toBe('');
    expect(element.querySelector('.icon').innerHTML).toBe('mimetypes/text-x-generic-symbolic.svg');
    expect(element.querySelector('.arrow').innerHTML).toBe('');
});

it('a file row is indented by its depth, and its level counts from one', async () => {
    const element = new FakeElement();
    await new FileRow(entry, 2).row().init(element);

    expect(element.properties['--depth']).toBe(2);
    expect(element.attributes['aria-level']).toBe('3');
});

it('a file row is not marked as something to expand', () => {
    const element = new FakeElement();
    new FileRow(entry, 0).row().update(element);
    expect(element.attributes).toEqual({ tabindex: '-1', 'aria-selected': 'false' });
});

it('a file row shows its Git status, and stops showing it', () => {
    const row = new FileRow(entry, 0);
    const element = new FakeElement();
    const shown = () => {
        row.row().update(element);

        return [element.dataset.status, element.title];
    };

    expect(shown()).toEqual(['', 'a <b>.js']);
    row.status = 'modified';
    expect(shown()).toEqual(['modified', 'a <b>.js (modified)']);
    row.problem = 'error';
    expect(shown()).toEqual(['modified', 'a <b>.js (modified, has errors)']);
    expect(element.dataset.problem).toBe('error');
    row.problem = null;
    row.status = null;
    expect(shown()).toEqual(['', 'a <b>.js']);
});

it('a click activates the file row', () => {
    let activated = 0;
    const row = new FileRow(entry, 0, () => activated++);
    expect(activated).toBe(0);
    row.row().click();
    expect(activated).toBe(1);
});

it('a file row focuses its element, once it has one', async () => {
    const row = new FileRow(entry, 0);
    const element = new FakeElement();
    row.focus();

    await row.row().init(element);
    expect(element.focused).toBe(false);
    row.focus();
    expect(element.focused).toBe(true);
});

it('a file row scrolls to its element, or does once it has one', async () => {
    const row = new FileRow(entry, 0);
    const element = new FakeElement();
    row.reveal();
    await row.row().init(element);
    expect(element.scrolledTo).toBe(1);

    row.reveal();
    expect(element.scrolledTo).toBe(2);
});
