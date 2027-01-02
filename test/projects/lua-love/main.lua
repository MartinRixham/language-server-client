local greeter = require("greeter")

function love.draw()
  love.graphics.print(greeter.greet("Ada"), 10, 10)
end
