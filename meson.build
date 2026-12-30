project('lsc',
  version: '0.1.0',
  meson_version: '>= 1.0',
)

gjs = find_program('gjs')

app_id = 'io.github.martinrixham.lsc'
datadir = get_option('prefix') / get_option('datadir')
appdir = datadir / meson.project_name()

# main.js and the page find Prakriti in <datadir>/prakriti, so it has to be
# installed with the same prefix.
install_data('src/main.js', install_dir: appdir)
install_subdir('src/launcher', install_dir: appdir)
install_subdir('src/frontend', install_dir: appdir)
install_symlink('lib',
  install_dir: appdir / 'frontend',
  pointing_to: '../../prakriti/frontend/lib',
)

wrapper = configure_file(
  input: 'data/lsc.in',
  output: 'lsc',
  configuration: { 'gjs': gjs.full_path(), 'appdir': appdir },
)
install_data(wrapper, install_dir: get_option('bindir'), install_mode: 'rwxr-xr-x')

install_data('data' / app_id + '.desktop', install_dir: get_option('datadir') / 'applications')

test('unit', gjs, args: ['-m', files('test/run.js')], protocol: 'tap')
