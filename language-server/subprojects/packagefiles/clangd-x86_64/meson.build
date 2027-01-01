project('clangd-x86_64', version: '23.1.0')

# Meson does not keep what a zip has executable, which running from the source needs.
run_command('chmod', '+x', 'clangd_23.1.0/bin/clangd', check: true)

# It finds the headers that come with it, in lib, from where it is itself.
install_subdir('clangd_23.1.0', install_dir: get_option('datadir') / 'lsc' / 'servers' / 'clangd-x86_64', strip_directory: true)
