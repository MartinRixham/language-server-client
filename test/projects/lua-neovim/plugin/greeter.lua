vim.api.nvim_create_user_command("Greet", function()
  vim.notify(require("greeter").greet("Ada"))
end, {})
