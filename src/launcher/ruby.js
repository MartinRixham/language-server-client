import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

// How Ruby's language server is run in a container. It finds what a project uses in
// the source of its gems, and the project's lock file says which those are. So they
// are downloaded without being installed, and nothing of the project's is run, not
// even its Gemfile.

const VERSION = '0.26.11';
const RUBY = '4.0.10';

const GEMS = [
    `ruby-lsp-${VERSION}=4cc8f1587237ff8c9031680b5491df901a82559eeaa1ae96863ffe700b32583d`,
    'language_server-protocol-3.17.0.6=5ef2c0c138f8267e1bc631d3328347d354f96724b0af22f2c79516120443b7f0',
];

// Where the image has Ruby's own library.
const LIBRARY = '/usr/local/lib/ruby';

const SCRIPTS = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('ruby');

const read = (name) => new TextDecoder().decode(SCRIPTS.get_child(name).load_contents(null)[1]);

const script = (name) => `ruby -e ${GLib.shell_quote(read(name))}`;

// Only what Ruby itself finds wrong. A project's RuboCop would have to be run.
export const rubyOptions = { formatter: 'none', linters: [] };

// Runs the user's own. It would evaluate the project's Gemfile, and install what that
// has, if it were not told of another. It looks in the directory that it is in.
export const rubyCommand = (path, folder) => ['env', `--chdir=${folder}`, 'BUNDLE_GEMFILE=/dev/null', path];

export const rubyContainer = {
    name: 'Ruby',
    projects: ['Gemfile'],
    // It is of use without one.
    alone: true,
    // What a folder uses can be elsewhere in the project that it is in.
    around: true,
    image: `docker.io/library/ruby:${RUBY}-slim-trixie`,
    library: `${script('install.rb')} "$1.part" ${GEMS.join(' ')} && mv -T "$1.part" "$1"`,
    libraryName: `ruby-lsp-${VERSION}-${RUBY}`,
    fetch: `${script('fetch.rb')} "$@"`,
    variables: ({ packages, library }) => ({
        HOME: '/tmp',
        LSC_PACKAGES: packages,
        BUNDLE_GEMFILE: `${packages}/Gemfile`,
        GEM_HOME: `${library}/gems`,
        GEM_PATH: `${library}/gems:${LIBRARY}/gems/${RUBY.replace(/\d+$/, '0')}`,
    }),
    command: ({ inside, packages }) => ['ruby', '-e', read('start.rb'), inside, packages],
    isReady: (method, { token, value } = {}) =>
        method === '$/progress' && token === 'indexing-progress' && value.kind === 'end',
    moved: ({ library }) => ({ from: LIBRARY, to: `${library}/ruby` }),
    options: () => ({}),
};
