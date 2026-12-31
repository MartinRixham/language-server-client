import { GitStatus } from '../src/frontend/git-status.js';

const statuses = (entries, ...paths) => {
    const status = new GitStatus(Object.entries(entries).map(([path, value]) => ({ path, status: value })));

    return paths.map((path) => status.of(path));
};

it('a file has its own status, or none', () => {
    expect(statuses({ '/p/a': 'modified' }, '/p/a', '/p/b')).toEqual(['modified', null]);
});

it('directories show that something inside them has changed', () => {
    expect(statuses({ '/p/a/b/c': 'added' }, '/p/a', '/p/a/b', '/p/a/d')).toEqual(['added', 'added', null]);
    expect(statuses({ '/p/a/gone': 'deleted' }, '/p/a')).toEqual(['modified']);
    expect(statuses({ '/p/a/b': 'ignored' }, '/p/a')).toEqual([null]);
});

it('a directory shows the most telling status inside it, in any order', () => {
    expect(statuses({ '/p/a/1': 'untracked', '/p/a/2': 'modified', '/p/a/3': 'added' }, '/p/a')).toEqual(['modified']);
    expect(statuses({ '/p/a/1': 'conflicted', '/p/a/b/2': 'modified' }, '/p/a', '/p/a/b'))
        .toEqual(['conflicted', 'modified']);
});

it('a directory is staged only if every change to tracked files in it is', () => {
    expect(statuses({ '/p/a/1': 'staged', '/p/a/2': 'added' }, '/p/a')).toEqual(['staged']);
    expect(statuses({ '/p/a/1': 'staged', '/p/a/2': 'modified' }, '/p/a')).toEqual(['modified']);
});

it('what is in an untracked or ignored directory is too', () => {
    const entries = { '/p/new': 'untracked', '/p/new/x.o': 'ignored', '/p/build': 'ignored', '/p/module': 'modified' };
    expect(statuses(entries, '/p/new', '/p/new/a/b', '/p/new/x.o', '/p/build/a', '/p/module/a', '/p/newer'))
        .toEqual(['untracked', 'untracked', 'ignored', 'ignored', null, null]);
});
