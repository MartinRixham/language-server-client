import GLib from 'gi://GLib';

import { linesIn } from './project.js';

// TypeScript 7 no longer has `baseUrl`, by which many projects import from their top, as in
// 'src/name'. It has its server see the settings that have that as if they said the same
// with `paths`, which it does have.

// A text or a comment in JSONC, or a comma with nothing after it.
const NOT_JSON = /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*[\]}])/g;

// The settings with no `baseUrl`, or null if they have none, or cannot be read.
export function withoutBaseUrl(text) {
    let settings;

    try {
        settings = JSON.parse(text.replace(/^\uFEFF/, '').replace(NOT_JSON, (_, string) => string ?? ''));
    }
    catch {
        return null;
    }

    const { baseUrl, paths = {}, ...others } = settings?.compilerOptions ?? {};
    if (typeof baseUrl !== 'string') return null;

    const from = (path) => {
        if (path.startsWith('/') || path.startsWith('${')) return path;

        const names = [...baseUrl.split('/'), ...path.split('/')].filter((name) => name && name !== '.');
        const start = baseUrl.startsWith('/') ? '/' : './';

        return start + names.join('/');
    };

    const moved = Object.fromEntries(Object.entries(paths).map(([name, places]) => [name, places.map(from)]));

    return { ...settings, compilerOptions: { ...others, paths: { ...moved, '*': moved['*'] ?? [from('*')] } } };
}

// The settings in a folder to give the server in place of what is on disk, as
// LanguageClient's provide takes them.
export async function typescriptSettings(folder) {
    // Those that others extend can have any name.
    const lines = await linesIn(folder, '"baseUrl"[[:space:]]*:', ['*.json', ':(exclude,glob)**/node_modules/**']);

    return [...new Set(lines.map(({ path }) => path))].flatMap((path) => {
        const settings = withoutBaseUrl(new TextDecoder().decode(GLib.file_get_contents(path)[1]));

        return settings ? [{ path, language: 'jsonc', text: JSON.stringify(settings) }] : [];
    });
}
