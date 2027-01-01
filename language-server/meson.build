# The language servers that come with lsc. This is a project of its own as Meson
# keeps all that a project downloads in one directory, and for lsc that is the
# grammars. It has to be installed with the same prefix.
project('lsc-language-server',
  version: '0.1.0',
  meson_version: '>= 1.0',
)

# They are downloaded, see subprojects/*.wrap, and install themselves. In the
# source, src/servers links to them. Some are programs for one processor.
arch = host_machine.cpu_family()
if arch not in ['x86_64', 'aarch64']
  error('There are no language servers to include for ' + arch)
endif

foreach server : ['bash-language-server', 'jdtls', 'pyright', 'vscode-css', 'vscode-json']
  subproject(server)
endforeach
foreach program : ['libatomic', 'lua-language-server', 'node', 'phpantom', 'rust-analyzer', 'shellcheck', 'typescript']
  subproject(program + '-' + arch)
endforeach
# It is not published for Arm.
if arch == 'x86_64'
  subproject('clangd-x86_64')
endif
