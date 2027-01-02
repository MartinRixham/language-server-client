import { filesIn, linesIn } from './project.js';

// Lua's server has with it what Busted, which most Lua is tested with, gives to tests. It
// would ask whether to use that, so is told to if there are any of its tests. A project's
// own .luarc.json comes before this.
//
// Likewise, a game made with LÖVE has what that gives it, and a plugin for Neovim has `vim`,
// though the server knows nothing of what is in that.
export async function luaSettings(folder) {
    const tests = await filesIn(folder, [':(glob)**/*_spec.lua', ':(glob)**/.busted']);
    const games = await linesIn(folder, '(^|[^[:alnum:]_.])love\\.[[:alpha:]]', [':(glob)**/main.lua', ':(glob)**/conf.lua']);
    const plugins = await linesIn(folder, '(^|[^[:alnum:]_.])vim\\.(api|fn|cmd|keymap|opt|uv|loop)[^[:alnum:]_]', ['*.lua']);

    return {
        Lua: {
            workspace: {
                checkThirdParty: false,
                library: [
                    ...(tests.length ? ['${3rd}/busted/library', '${3rd}/luassert/library'] : []),
                    ...(games.length ? ['${3rd}/love2d/library'] : []),
                ],
            },
            ...(plugins.length && { diagnostics: { globals: ['vim'] } }),
        },
    };
}
