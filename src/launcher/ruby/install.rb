# Installs the gems of Ruby's language server to the directory it is given, each as
# name=sum after that: see ruby.js. Ruby itself has the rest of what it needs. Its own
# source is copied there too, for the user to read.

require 'digest'
require 'fileutils'
require 'open-uri'
require 'rbconfig'
require 'rubygems/installer'

directory = ARGV.shift
FileUtils.rm_rf(directory)
FileUtils.mkdir_p(directory)

ARGV.each do |gem|
  name, sum = gem.split('=')
  text = URI.parse("https://rubygems.org/gems/#{name}.gem").open(&:read)
  raise "#{name} is not what it was" unless Digest::SHA256.hexdigest(text) == sum

  path = "/tmp/#{name}.gem"
  File.binwrite(path, text)
  Gem::Installer.at(path, install_dir: File.join(directory, 'gems'), ignore_dependencies: true, document: []).install
end

FileUtils.cp_r(RbConfig::CONFIG['rubylibprefix'], File.join(directory, 'ruby'))
