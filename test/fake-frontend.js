// Stands in for what the page gives the frontend: the app's API and fetch.

import Gio from 'gi://Gio';

const frontend = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('../src/frontend');

globalThis.app = { api: { call: async (name, argument) => (name === 'icon' ? argument : null) } };
globalThis.requestAnimationFrame = (callback) => callback();
globalThis.ResizeObserver = class {
    observe() { }

    disconnect() { }
};
globalThis.fetch = async (file) => ({
    text: async () => new TextDecoder().decode(frontend.resolve_relative_path(file).load_contents(null)[1]),
});
