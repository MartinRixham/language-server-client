#!/usr/bin/env -S gjs -m

import System from 'system';

// A link to Prakriti's launcher: in the submodule here, and in
// <prefix>/share/prakriti once installed.
import { run } from './prakriti/application.js';

import { closeApi } from './launcher/close.js';
import { fileApi } from './launcher/files.js';
import { folderApi } from './launcher/folder.js';
import { gitApi } from './launcher/git.js';

const ID = 'io.github.martinrixham.lsc';

const api = { ...fileApi(), ...folderApi(ID), ...gitApi(), ...closeApi() };

System.exit(run(ID, undefined, 1000, 680, 'frontend', api));
