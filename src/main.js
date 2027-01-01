#!/usr/bin/env -S gjs -m

import System from 'system';

import { run } from './prakriti/application.js';

import { downloadConsent } from './launcher/download.js';
import { fileApi } from './launcher/files.js';
import { folderApi } from './launcher/folder.js';
import { gitApi } from './launcher/git.js';
import { problemApi } from './launcher/problems.js';
import { searchApi } from './launcher/search.js';
import { sidebarApi } from './launcher/sidebar.js';
import { FolderWatcher, watchApi } from './launcher/watch.js';

const ID = 'io.github.martinrixham.language-server-client';

const watcher = new FolderWatcher();

const api = {
    ...fileApi((path) => watcher.watchDirectory(path)), ...watchApi(watcher), ...folderApi(ID), ...gitApi(),
    ...sidebarApi(ID), ...searchApi(), ...problemApi(undefined, undefined, { consent: downloadConsent(ID) }),
};

System.exit(run(ID, undefined, 1000, 680, 'frontend', api));
