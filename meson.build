project('lsc',
  version: '0.1.0',
  meson_version: '>= 1.4',
  subproject_dir: 'grammar',
)

gjs = find_program('gjs')

app_id = 'io.github.martinrixham.language-server-client'
datadir = get_option('prefix') / get_option('datadir')
appdir = datadir / meson.project_name()

# main.js and the page find Prakriti in <datadir>/prakriti, so it has to be
# installed with the same prefix.
install_data('src/main.js', install_dir: appdir)
install_subdir('src/launcher', install_dir: appdir)
# In the source this links to the submodule, to run it without installing.
install_symlink('prakriti',
  install_dir: appdir,
  pointing_to: '../prakriti/launcher',
)
# Its lib is a link to the submodule, for the tests; the installed one is below.
install_subdir('src/frontend', install_dir: appdir, exclude_files: ['lib'],
  exclude_directories: ['tree-sitter'])
install_symlink('lib',
  install_dir: appdir / 'frontend',
  pointing_to: '../../prakriti/frontend/lib',
)

# These say where the app is to download the language servers from that do not come
# with it. They are not there in a build of the Flatpak that includes the servers.
if import('fs').is_dir('language-server')
  wraps = []
  foreach server : ['bash-language-server', 'jdtls', 'pyright', 'vscode-css', 'vscode-json', 'clangd-x86_64']
    wraps += 'language-server/subprojects' / server + '.wrap'
  endforeach
  foreach program : ['libatomic', 'lua-language-server', 'node', 'phpantom', 'rust-analyzer', 'shellcheck', 'typescript']
    foreach arch : ['aarch64', 'x86_64']
      wraps += 'language-server/subprojects' / program + '-' + arch + '.wrap'
    endforeach
  endforeach
  install_data(wraps, install_dir: appdir / 'wraps')
endif

# Tree-sitter and its grammars, which are downloaded: see grammar/*.wrap. In the source,
# src/frontend/tree-sitter links to the grammars' queries, and to what is built.
tree_sitter_dir = appdir / 'frontend' / 'tree-sitter'
license_dir = datadir / 'licenses' / app_id
parsers = {}
foreach language : [
  'bash',
  'c',
  'c-sharp',
  'cpp',
  'css',
  'diff',
  'dockerfile',
  'go',
  'html',
  'ini',
  'java',
  'javascript',
  'json',
  'kotlin',
  'lua',
  'make',
  'markdown',
  'php',
  'python',
  'ruby',
  'rust',
  'scala',
  'scss',
  'toml',
  'typescript',
  'xml',
  'yaml',
]
  grammar = subproject('tree-sitter-' + language)
  parsers += grammar.get_variable('parsers')
  install_data(grammar.get_variable('queries'), install_dir: tree_sitter_dir / language / 'queries')
  install_data(grammar.get_variable('license'), install_dir: license_dir / 'tree-sitter-' + language)
endforeach

subdir('parser')
install_data(tree_sitter.get_variable('license'), install_dir: license_dir / 'tree-sitter')
install_data(tree_sitter.get_variable('library_license'), install_dir: license_dir / 'wasi-libc')

wrapper = configure_file(
  input: 'data/lsc.in',
  output: 'lsc',
  configuration: { 'gjs': gjs.full_path(), 'appdir': appdir },
)
install_data(wrapper, install_dir: get_option('bindir'), install_mode: 'rwxr-xr-x')

install_data('data' / app_id + '.desktop', install_dir: get_option('datadir') / 'applications')
install_data('data' / app_id + '.svg', install_dir: get_option('datadir') / 'icons' / 'hicolor' / 'scalable' / 'apps')

# Which says what types of file each app opens.
import('gnome').post_install(update_desktop_database: true)

# The Jasmine runner that GJS is tested with, from gjs-tests or the GNOME SDK. It
# exits with 0 even when a test fails, so the result has to come from its TAP.
minijasmine = find_program('minijasmine',
  dirs: import('fs').parent(gjs.full_path()) / '../libexec/installed-tests/gjs',
  required: false,
)
if minijasmine.found()
  test('unit', minijasmine,
    args: [files('test/run.js'), '-m'],
    # Otherwise it logs every step of GJS's own start to stderr.
    env: { 'GJS_DEBUG_OUTPUT': '/dev/null' },
    protocol: 'tap',
    suite: 'unit',
  )

  # Apart, as these wait for the language servers.
  test('real-servers', minijasmine,
    args: [files('test/real-servers.test.js'), '-m'],
    env: { 'GJS_DEBUG_OUTPUT': '/dev/null' },
    protocol: 'tap',
    suite: 'unit',
    timeout: 120,
  )

  # The app in a real window, in a headless mutter, as Prakriti tests its own.
  # They are skipped without one.
  mutter = find_program('mutter', required: get_option('integration_tests'))
  dbus_run_session = find_program('dbus-run-session', required: get_option('integration_tests'))
  if mutter.found() and dbus_run_session.found()
    foreach name : ['external-changes', 'open-file']
      test(name, find_program('sh'),
        args: [files('prakriti/test/integration/run.sh'), minijasmine.full_path(),
          files('test/integration' / name + '.test.js'), '-m'],
        env: { 'GJS_DEBUG_OUTPUT': '/dev/null' },
        protocol: 'tap',
        suite: 'integration',
        timeout: 60,
      )
    endforeach
  endif
else
  warning('minijasmine not found, so there are no tests: install gjs-tests')
endif
