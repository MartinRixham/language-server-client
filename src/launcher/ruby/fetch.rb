# Downloads the source of the gems that the projects at the paths it is given are
# locked to, for Ruby's language server to read: see ruby.js. They are not installed,
# as that would run what is in them, and nor is anything of the projects' run, as a
# Gemfile is. What they are locked to is then written for the server.

require 'bundler'
require 'fileutils'
require 'open-uri'
require 'rubygems/package'

THREADS = 8

packages = ENV.fetch('LSC_PACKAGES')
gems = File.join(packages, 'gems')
specifications = File.join(packages, 'specifications')
FileUtils.mkdir_p([gems, specifications])

locks = ARGV.map { |project| File.join(project, 'Gemfile.lock') }.select { |path| File.file?(path) }
parsed = locks.filter_map do |path|
  Bundler::LockfileParser.new(File.read(path))
rescue StandardError => e
  warn("#{path}: #{e.message}")
end

# Any platform's has the source, but not all have the same.
preference = lambda do |spec|
  platform = spec.platform.to_s
  next 0 if platform == 'ruby'

  platform.include?('linux') ? 1 : 2
end

# Others are in the project, or Git's.
wanted = parsed.flat_map(&:specs)
  .select { |spec| spec.source.instance_of?(Bundler::Source::Rubygems) }
  .group_by { |spec| [spec.name, spec.version] }
  .map { |_, same| same.min_by(&preference) }

download = lambda do |spec|
  described = File.join(specifications, "#{spec.name}-#{spec.version}.gemspec")
  next true if File.exist?(described)

  found = spec.source.remotes.reverse.any? do |remote|
    base = remote.to_s
    next false unless base.start_with?('https://')

    package = Gem::Package.new(StringIO.new(URI.parse("#{base.chomp('/')}/gems/#{spec.full_name}.gem").open(&:read)))
    about = package.spec
    next false unless about.name == spec.name && about.version == spec.version

    # So that it is used as it is, whatever it is for and with nothing compiled.
    about.platform = 'ruby'
    about.extensions = []
    package.extract_files(File.join(gems, about.full_name))
    File.write("#{described}.part", about.to_ruby)
    File.rename("#{described}.part", described)
    true
  rescue StandardError => e
    warn("#{spec.full_name}: #{e.message}")
    false
  end

  found
end

queue = Queue.new(wanted)
queue.close
results = Array.new(THREADS) do
  Thread.new do
    all = true
    while (spec = queue.pop)
      all = download.call(spec) && all
    end
    all
  end
end.map(&:value)

# The server takes the newest there is, which may be from before.
names = wanted.map { |spec| "#{spec.name}-#{spec.version}" }
Dir.children(specifications).each do |name|
  next if names.include?(name.delete_suffix('.gemspec'))

  FileUtils.rm_rf([File.join(specifications, name), File.join(gems, name.delete_suffix('.gemspec'))])
end

there = wanted.select { |spec| File.exist?(File.join(specifications, "#{spec.name}-#{spec.version}.gemspec")) }
newest = there.group_by(&:name).map { |_, same| same.max_by(&:version) }.sort_by(&:name)

File.write(File.join(packages, 'Gemfile'), '')
File.write(File.join(packages, 'Gemfile.lock'), <<~LOCK)
  GEM
    remote: https://rubygems.org/
    specs:
  #{newest.map { |spec| "    #{spec.name} (#{spec.version})" }.join("\n")}

  PLATFORMS
    ruby

  DEPENDENCIES
LOCK

exit(results.all? && parsed.length == locks.length)
