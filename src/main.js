#!/usr/bin/env -S gjs -m

import System from 'system';

// Prakriti, installed beside this program's directory in <prefix>/share.
import { run } from '../prakriti/launcher/application.js';

import { closeApi } from './launcher/close.js';
import { fileApi } from './launcher/files.js';
import { folderApi } from './launcher/folder.js';

const ID = 'io.github.martinrixham.lsc';

const api = { ...fileApi(), ...folderApi(ID), ...closeApi() };

System.exit(run(ID, undefined, 1000, 680, 'frontend', api));
