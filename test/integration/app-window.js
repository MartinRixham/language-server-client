// The app in a real window, as main.js runs it, for the tests to drive. What the
// user chooses in a dialog comes from the test, and there are no language servers, but
// for those that the test has problemApi find.

import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

import { evaluate, loaded, waitFor } from '../../prakriti/test/integration/helpers.js';
import { fileApi } from '../../src/launcher/files.js';
import { gitApi } from '../../src/launcher/git.js';
import { problemApi } from '../../src/launcher/problems.js';
import { searchApi } from '../../src/launcher/search.js';
import { sidebarApi } from '../../src/launcher/sidebar.js';
import { FolderWatcher, watchApi } from '../../src/launcher/watch.js';
import { Desktop } from '../../src/prakriti/desktop.js';
import { iconApi } from '../../src/prakriti/icons.js';
import { stringApi, stringsScript } from '../../src/prakriti/strings.js';
import { AppWindow } from '../../src/prakriti/window.js';

const ID = 'io.github.martinrixham.language-server-client.Test';

// How long the app must have asked the launcher for nothing to have settled.
const QUIET = 300;

const source = (path) => Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path(`../../src/${path}`);

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export class TestWindow {

    #window;

    #folder = null;

    #problems;

    // The calls of the launcher that are under way, and when the last one ended.
    #calls = 0;

    #lastCall = 0;

    constructor(...problems) {
        this.#problems = problems.length ? problems : [async () => null];
    }

    // Shows the window, without a folder.
    async open() {
        const app = new Adw.Application({ application_id: ID, flags: Gio.ApplicationFlags.NON_UNIQUE });
        app.register(null);
        // As running it would.
        app.set_default();

        const [, bridge] = source('prakriti/inject/bridge.js').load_contents(null);
        const watcher = new FolderWatcher();
        const api = this.#counted({
            icon: iconApi(), string: stringApi(),
            ...fileApi((path) => watcher.watchDirectory(path)), ...watchApi(watcher), ...gitApi(), ...searchApi(),
            ...sidebarApi(ID, GLib.get_user_runtime_dir()), ...problemApi(...this.#problems),
            lastFolder: () => null,
            chooseFolder: () => this.#folder,
        });

        this.#window = new AppWindow(app, undefined, 1000, 680, source('frontend/index.html').get_uri(), api,
            new Desktop(Adw.StyleManager.get_default(), Gtk.Settings.get_default()),
            stringsScript({}, {}) + new TextDecoder().decode(bridge));
        await loaded(this.#window.view);
        // The last of the actions that the page adds as it starts.
        await waitFor(() => this.#window.win.lookup_action('redo'), 'the page to start');
        await this.setFocused(true);
    }

    close() {
        this.#window.view.terminate_web_process();
        this.#window.win.destroy();
    }

    // The heading of the dialog that is shown, or null if none is.
    get question() {
        return this.#window.win.visible_dialog?.heading ?? null;
    }

    // Answers it with the button that has this label.
    answer(label) {
        const find = (widget) => {
            if (widget instanceof Gtk.Button && widget.label === label) return widget;

            for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
                const found = find(child);
                if (found) return found;
            }

            return null;
        };

        find(this.#window.win.visible_dialog).emit('clicked');
    }

    // Opens a folder as the user would, and waits until all of it is shown.
    async openFolder(path) {
        const name = GLib.path_get_basename(path);
        this.#folder = { path, name, repository: true };
        this.#window.view.activate_action('win.open-folder', null);
        await waitFor(() => this.evaluate(`document.querySelector('.folder-name')?.textContent === '${name}'`),
            'the folder to open');
        await this.settle();
    }

    // Clicks the row of the tree with this name, and waits for what it opens.
    async click(name) {
        await this.evaluate(`[...document.querySelectorAll('.tree-row')]
            .find((row) => row.querySelector('.name')?.textContent === '${name}').click()`);
        await this.settle();
    }

    // Tells the page that the window has the focus, or has lost it. In a compositor
    // without a keyboard, as the tests run in, it never has it by itself.
    async setFocused(focused) {
        const { controller } = this.#window;
        const state = { ...controller.state(), focused };
        controller.state = () => state;
        controller.stateChanged();
        await this.settle();
    }

    evaluate(expression) {
        return evaluate(this.#window.view, expression);
    }

    // Waits until the app has nothing under way. Otherwise a refresh that began
    // before a change could find it, as if the app had noticed it.
    async settle() {
        // What was just done may have yet to reach the launcher.
        const start = Date.now();

        await waitFor(() => !this.#calls && Date.now() - Math.max(start, this.#lastCall) > QUIET,
            'the app to settle');
    }

    // The same functions, but noting when they run.
    #counted(api) {
        return Object.fromEntries(Object.entries(api).map(([name, fn]) => {
            // These wait for as long as there is no news.
            if (['nextProblems', 'nextNotices', 'nextQuestion', 'nextChanges'].includes(name)) return [name, fn];

            return [name, async (...args) => {
                this.#calls++;
                try {
                    return await fn(...args);
                }
                finally {
                    this.#calls--;
                    this.#lastCall = Date.now();
                }
            }];
        }));
    }
}

// Fails unless read() comes to equal `expected` within so many milliseconds.
export async function expectWithin(milliseconds, read, expected) {
    const end = Date.now() + milliseconds;
    let value = await read();

    while (JSON.stringify(value) !== JSON.stringify(expected) && Date.now() < end) {
        await delay(20);
        value = await read();
    }

    expect(value).withContext(`after ${milliseconds} ms`).toEqual(expected);
}
