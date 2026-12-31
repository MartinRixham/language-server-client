project('rust-analyzer-aarch64', version: '2026.12.28')

# Meson does not keep what a zip has executable, which running from the source needs.
run_command('chmod', '+x', 'extension/server/rust-analyzer', check: true)

install_data('extension/server/rust-analyzer', install_dir: get_option('datadir') / 'lsc' / 'servers' / 'rust-analyzer-aarch64', install_mode: 'rwxr-xr-x')
install_data('extension/LICENSE.txt', install_dir: get_option('datadir') / 'lsc' / 'servers' / 'rust-analyzer-aarch64')
