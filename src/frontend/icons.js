import { loadIcon as fetchIcon } from './lib/files.js';

const icons = new Map();

// The icon's SVG, fetched from the launcher once however many rows show it.
export function loadIcon(name) {
    if (!icons.has(name)) {
        const icon = fetchIcon(name);
        icons.set(name, icon);
        // So that the next to need it tries again.
        icon.catch(() => icons.delete(name));
    }

    return icons.get(name);
}
