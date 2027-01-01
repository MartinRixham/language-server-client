project('lua-language-server-aarch64', version: '3.19.4')

destination = get_option('datadir') / 'lsc' / 'servers' / 'lua-language-server-aarch64'

# It finds the rest from where its program is.
foreach directory : ['bin', 'locale', 'meta', 'script']
  install_subdir(directory, install_dir: destination)
endforeach
# It has its version from the changelog.
install_data('main.lua', 'debugger.lua', 'changelog.md', 'LICENSE', install_dir: destination)
