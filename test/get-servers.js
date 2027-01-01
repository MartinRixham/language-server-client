// Downloads the language servers that test/real-servers.test.js needs, to where the app
// has them, as it would itself once the user has agreed. Run it with gjs -m.

import System from 'system';

import { download } from '../src/launcher/find-server.js';
import { serverFor } from '../src/launcher/language-servers.js';

const NAMES = ['a.js', 'a.py', 'a.rs', 'a.java', 'a.sh', 'a.json', 'a.css', 'a.lua', 'a.php'];

const user = { agrees: async () => true, tell: print };
const got = await Promise.all(NAMES.map((name) => download(serverFor(name).server, user)));

System.exit(got.every((each) => each) ? 0 : 1);
