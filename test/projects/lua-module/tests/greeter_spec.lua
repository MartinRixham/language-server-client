local greeter = require("greeter")

describe("greeter", function()
  it("greets by name", function()
    assert(greeter.greet("Ada") == "Hello, Ada")
  end)
end)
