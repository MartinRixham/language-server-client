# Builds a module of WebAssembly for each language, with Tree-sitter in it. Clang can do
# that with no more than a linker for it, which LLVM has too.
fs = import('fs')
clang = find_program('clang')
wasm_ld = find_program('wasm-ld')

tree_sitter = subproject('tree-sitter')

compile = [clang, '--target=wasm32-unknown-unknown', '-std=c11', '-O2', '-DNDEBUG', '-nostdlibinc',
  '-isystem', tree_sitter.get_variable('library_includes')]
foreach directory : tree_sitter.get_variable('includes')
  compile += ['-I', directory]
endforeach

# These are the same for all. Clang would otherwise have memcpy call itself.
objects = []
foreach source : tree_sitter.get_variable('core') + tree_sitter.get_variable('library')
  objects += custom_target(
    input: source,
    output: '@BASENAME@.o',
    command: compile + ['-fno-builtin', '-c', '@INPUT@', '-o', '@OUTPUT@'],
  )
endforeach

# The stack comes first, so that it cannot grow into anything else.
link = ['-nostdlib', '-fuse-ld=' + wasm_ld.full_path(),
  '-Wl,--no-entry,--strip-all,--stack-first,-z,stack-size=1048576']

# The tests depend on these, as meson test builds nothing else.
parser_modules = []
foreach name, sources : parsers
  parser_modules += custom_target(
    input: [files('binding.c'), sources, objects],
    output: name + '.wasm',
    depend_files: 'scanner.h',
    # Some of the grammars share a file that is elsewhere but includes what each has.
    command: compile + ['-include', meson.current_source_dir() / 'scanner.h', '-I', fs.parent(sources[0].full_path()), '-DLANGUAGE=tree_sitter_' + name, '@INPUT@', '-o', '@OUTPUT@'] + link,
    install: true,
    install_dir: tree_sitter_dir / 'parsers',
  )
endforeach
