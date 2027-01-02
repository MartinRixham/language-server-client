import GLib from 'gi://GLib';

const join = (...names) => GLib.build_filenamev(names);

// In Flatpak this is the app's own, which has the same path on the host.
const CACHE = join(GLib.get_user_cache_dir(), 'lsc');

// The language servers that the app has downloaded.
export const DOWNLOADS = join(CACHE, 'servers');

// What containers use.
export const CONTAINERS = join(CACHE, 'containers');

// The text of what is defined where there is no file, such as in a library.
export const SOURCES = join(CACHE, 'sources');

// Settings for a server to find what is wrong in, each for a moment.
export const TRIALS = join(CACHE, 'trials');

const hash = (text) => GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1);

// What is kept of a project for a server, by its name, for no other to use:
// { id, own, packages, built }, where `own` has the others in it.
export function cacheOf(root, name) {
    const id = `${name.toLowerCase()}-${hash(root)}`;
    const own = join(CONTAINERS, 'projects', id);

    return { id, own, packages: join(own, 'packages'), built: join(own, 'built') };
}
