import { BindingRoot } from './lib/datum/Datum.js';
import { Application } from './lib/application.js';
import { Window } from './lib/window.js';

import { AppHeader } from './app-header.js';
import { Workspace } from './workspace.js';

const header = new AppHeader(
    () => workspace.chooseFolder(),
    () => workspace.back(),
    () => workspace.forward(),
    () => workspace.save()
);
const workspace = new Workspace(header);

new BindingRoot(new Application(new Window(header, workspace)));

app.actions.add('open-folder', ['<Control>o'], () => workspace.chooseFolder());
app.actions.add('back', ['<Alt>Left'], () => workspace.back());
app.actions.add('forward', ['<Alt>Right'], () => workspace.forward());
app.actions.add('save', ['<Control>s'], () => workspace.save());
app.actions.add('undo', ['<Control>z'], () => workspace.undo());
app.actions.add('redo', ['<Control><Shift>z', '<Control>y'], () => workspace.redo());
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

workspace.restore();
