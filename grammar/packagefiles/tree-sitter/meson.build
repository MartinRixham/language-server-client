project('tree-sitter', version: '0.27.3')

license = files('LICENSE')
core = files('lib/src/lib.c')
includes = [meson.current_source_dir() / 'lib/include', meson.current_source_dir() / 'lib/src']
# What C has of its own, as there is none for WebAssembly in a compiler.
library = files('lib/src/wasm-stdlib/libc.c', 'lib/src/wasm-stdlib/stdio.c')
library_license = files('lib/src/wasm-stdlib/libc/LICENSE')
library_includes = meson.current_source_dir() / 'crates/language/wasm/include'
