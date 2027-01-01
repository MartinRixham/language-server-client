import { BindingRoot } from './lib/datum/Datum.js';
import { Application } from './lib/application.js';
import { Window } from './lib/window.js';

import { AppHeader } from './app-header.js';
import { Layout } from './layout.js';
import { Search } from './search.js';
import { Workspace } from './workspace.js';

// For what shows something else in the workspace.
const leaveSearch = (action) => () => {
    search.close();
    action();
};

const chooseFolder = leaveSearch(() => workspace.chooseFolder());
const back = leaveSearch(() => workspace.back());
const forward = leaveSearch(() => workspace.forward());

// Not in a file that is out of sight.
const unlessSearching = (action) => () => {
    if (!search.isOpen) {
        action();
    }
};

const header = new AppHeader(
    chooseFolder,
    back,
    forward,
    () => workspace.save(),
    (text) => search.search(text),
    () => search.close()
);

const layout = new Layout();
const workspace = new Workspace(header, layout);
const appWindow = new Window(header, layout);
const search = new Search(
    header,
    layout,
    () => workspace.flush(),
    (path, name, place) => workspace.open(path, name, place),
    () => workspace.showEditor()
);

new BindingRoot(new Application(appWindow));

app.actions.add('open-folder', ['<Control>o'], chooseFolder);
app.actions.add('back', ['<Alt>Left'], back);
app.actions.add('forward', ['<Alt>Right'], forward);
app.actions.add('save', ['<Control>s'], () => workspace.save());
app.actions.add('search', ['<Control>f'], () => search.open(workspace.fileTree.path));
app.actions.add('undo', ['<Control>z'], unlessSearching(() => workspace.undo()));
app.actions.add('redo', ['<Control><Shift>z', '<Control>y'], unlessSearching(() => workspace.redo()));
app.actions.add('confirm-close', [], () => workspace.close());

// The user may be back from running git, or changing files, elsewhere.
let focused = false;

app.win.onState((state) => {
    // It may be some other change, such as to its size.
    if (state.focused && !focused) {
        workspace.refresh();
    }

    focused = state.focused;
});

layout.restore();
// What the app was started with, if anything, opens over the last folder.
workspace.restore().finally(() => app.files.onOpen((files) => {
    search.close();
    workspace.openFiles(files);
}));
