// Opens files as a user does who agrees to whatever the app offers to download, so that a
// server that is missing is had in the same way as in the app.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import { serverFor } from '../src/launcher/language-servers.js';
import { outputOf } from '../src/launcher/process.js';

// How long all that a server needs may take to download, in milliseconds.
export const DOWNLOAD_TIME = 900_000;

const WRAPS = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('../src/servers').get_path();

// Whether the app can get the server for a file of this name at all. Some are only ever
// the user's own.
export async function canBeHad(name) {
    const { server: { command, container, downloaded } } = serverFor(name);
    if (container || GLib.find_program_in_path(command[0])) return true;
    if (!downloaded) return false;

    const part = downloaded.split('/')[0].replace('{arch}', await outputOf(['uname', '-m']));

    return GLib.file_test(`${WRAPS}/${part}.wrap`, GLib.FileTest.EXISTS);
}

// Resolves once the server for it has started, or cannot.
export async function openAsUser(api, folder, path, version, text) {
    const opening = api.openDocument(folder, path, version, text);

    if (await api.serverOffer(path)) {
        api.answerServerOffer(path, true);
    }

    await opening;
}
