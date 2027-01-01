project('libatomic-aarch64', version: '12.2.0')

# The name that Node asks for is a link to this.
install_data('lib/libatomic.so.1.2.0', rename: 'libatomic.so.1', install_dir: get_option('datadir') / 'lsc' / 'servers' / 'libatomic-aarch64', install_mode: 'rwxr-xr-x')
install_data('share/licenses/gcc-libs/RUNTIME.LIBRARY.EXCEPTION', 'COPYING3', install_dir: get_option('datadir') / 'lsc' / 'servers' / 'libatomic-aarch64')
