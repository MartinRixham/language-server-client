import { BindingRoot } from './lib/datum/Datum.js';
import { Application } from './lib/application.js';
import { Window } from './lib/window.js';

import { AppHeader } from './app-header.js';
import { Workspace } from './workspace.js';

const header = new AppHeader(() => workspace.chooseFolder(), () => workspace.save());
const workspace = new Workspace(header);

new BindingRoot(new Application(new Window(header, workspace)));

app.actions.add('open-folder', ['<Control>o'], () => workspace.chooseFolder());
app.actions.add('save', ['<Control>s'], () => workspace.save());
app.actions.add('undo', ['<Control>z'], () => workspace.undo());
app.actions.add('redo', ['<Control><Shift>z', '<Control>y'], () => workspace.redo());
app.actions.add('confirm-close', [], () => workspace.close());

// The user may be back from running git, or changing files, elsewhere.
app.win.onState((state) => {
    if (state.focused) {
        workspace.refreshStatus();
    }
});

workspace.restore();
