project('pyright', version: '1.1.414')

install_data('package/langserver.index.js', 'package/package.json', 'package/LICENSE.txt',
  install_dir: get_option('datadir') / 'lsc' / 'servers' / 'pyright')
install_subdir('package/dist', install_dir: get_option('datadir') / 'lsc' / 'servers' / 'pyright', exclude_files: [
  'pyright-internal.js.map',
  'pyright-langserver.js.map',
  'pyright.js.map',
  'vendor.js.map',
])
