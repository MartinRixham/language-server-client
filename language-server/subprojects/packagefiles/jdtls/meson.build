project('jdtls', version: '1.64.0')

# It is the same for any processor, and the other systems' settings are not needed.
foreach directory : ['config_linux', 'plugins']
  install_subdir(directory, install_dir: get_option('datadir') / 'lsc' / 'servers' / 'jdtls')
endforeach
