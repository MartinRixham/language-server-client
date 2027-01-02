local greeter = {}

---@param name string
---@return string
function greeter.greet(name)
  return "Hello, " .. name
end

return greeter
