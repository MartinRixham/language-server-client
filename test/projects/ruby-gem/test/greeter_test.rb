require 'minitest/autorun'
require_relative '../lib/greeter'

class GreeterTest < Minitest::Test
  def test_greets_by_name
    assert_equal 'Hello, Ada', Greeter.greet('Ada')
  end
end
