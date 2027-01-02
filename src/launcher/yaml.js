import GLib from 'gi://GLib';

import { DOWNLOADS } from './cache.js';

// Where the server's own messages are. It fails to start without them, and looks for them in
// the wrong place in the copy that the app downloads.
const MESSAGES = GLib.build_filenamev([DOWNLOADS, 'yaml-language-server', 'l10n']);

// What to tell YAML's server as it starts. The user's own finds them, if that is all there is.
export const yamlOptions = () => (GLib.file_test(MESSAGES, GLib.FileTest.IS_DIR) ? { l10nPath: MESSAGES } : {});
