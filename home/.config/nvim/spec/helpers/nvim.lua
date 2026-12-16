-- A child Neovim per spec, through yo-dawg: it boots the config under test with its plugins, not the machine's, and
-- the one flag keeps a throwaway process from writing swap files.
local yd = require('yo-dawg')
local child_env = require('helpers/env')

local M = {}

local spawn = yd:with_cmd({ vim.v.progpath, '--embed', '--headless', '--cmd', 'set noswapfile' })

--- @param opts? { env?: table<string, string>, width?: integer, height?: integer }
--- @return table<string, function> child
function M.start(opts)
	opts = opts or {}
	return spawn.start({
		env = child_env(opts.env),
		width = opts.width or 80,
		height = opts.height or 24,
	})
end

--- @param child table<string, function>
function M.stop(child)
	yd.stop(child, 2000)
end

return M
