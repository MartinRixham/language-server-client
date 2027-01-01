import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { containerCommand, containServer, projectsOf } from '../src/launcher/container.js';
import { removeTree } from './remove-tree.js';

describe('a server in a container', () => {
    let folder;

    const write = (name) => {
        GLib.mkdir_with_parents(GLib.path_get_dirname(`${folder}/${name}`), 0o700);
        GLib.file_set_contents(`${folder}/${name}`, '');
    };

    beforeEach(() => { folder = GLib.Dir.make_tmp('lsc-XXXXXX'); });

    afterEach(() => removeTree(Gio.File.new_for_path(folder)));

    it('is given the whole of a project that the folder is in', () => {
        write('made.toml');
        write('in/made.toml');
        write('in/src/a');
        expect(projectsOf(`${folder}/in/src`, ['made.toml'])).toEqual({ root: folder, projects: [`${folder}/in`] });
        expect(projectsOf(`${folder}/in/src`, ['made.toml'], folder))
            .toEqual({ root: `${folder}/in`, projects: [`${folder}/in`] });
    });

    it('is given the projects in a folder that is not one', () => {
        write('a/made.toml');
        write('b/made.toml');
        write('c/d/made.toml');
        const { root, projects } = projectsOf(folder, ['made.toml']);
        expect(root).toBe(folder);
        expect(projects.toSorted()).toEqual([`${folder}/a`, `${folder}/b`]);
    });

    it('can write only what it builds, and has no network', () => {
        const command = containerCommand({ image: 'image', variables: ({ built }) => ({ OUT: built }) }, {
            server: '/app/x/server', root: '/project', packages: '/packages', built: '/built', library: '/library',
        });
        const volumes = command.filter((each) => each.startsWith('--volume='));
        expect(volumes.filter((each) => !each.endsWith(':ro'))).toEqual(['--volume=/built:/built:rw']);
        expect(volumes).toContain('--volume=/project:/project:ro');
        expect(command).toContain('--network=none');
        expect(command.slice(-3)).toEqual(['--env=OUT=/built', 'image', '/server/server']);
    });

    it('has the network only to import a project, and still cannot change it', () => {
        const command = containerCommand({ image: 'image', images: { '/other': 'second' }, command: ({ server }) => ['run', server] }, {
            id: 'x', server: '/app/server', root: '/project', packages: '/packages', built: '/built', library: null,
        }, true);
        expect(command).not.toContain('--network=none');
        expect(command).toContain('--volume=/project:/project:O');
        expect(command).toContain('--volume=/app/server:/server:ro');
        expect(command).toContain('--mount=type=image,source=second,destination=/other');
        expect(command.slice(-3)).toEqual(['image', 'run', '/server']);
    });

    it('is not for one that needs none, or if there is no project, or a compiler', async () => {
        const container = { projects: ['made.toml'], installed: 'true' };
        const tell = () => fail('told of it');
        expect(await containServer({}, folder, tell)).toBe(null);
        expect(await containServer({ container }, folder, tell)).toBe(null);
        write('made.toml');
        expect(await containServer({ container }, folder, tell)).toBe(null);
    });
});
