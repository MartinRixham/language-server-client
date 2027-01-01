# Starts Ruby's language server in a container, for the folder that it is given: see
# ruby.js. It finds the project's gems where fetch.rb put them, but only to read, as
# if they were where it looks for its own, those would be used in place of its own.

require 'bundler'

folder, packages = ARGV.shift(2)

PROJECT_GEMS = Dir.glob(File.join(packages, 'specifications', '*.gemspec'))
  .filter_map { |path| Gem::Specification.load(path) }
  .sort_by(&:version)
  .to_h { |spec| [spec.name, spec] }

Gem::Specification.singleton_class.prepend(Module.new do
  def find_by_name(name, *requirements)
    (PROJECT_GEMS[name] if requirements.empty?) || super
  end
end)

gem 'ruby-lsp'
Dir.chdir(folder)
load Gem.bin_path('ruby-lsp', 'ruby-lsp')
