-- Children run against this checkout's config and data, which the XDG vars pin, and get an empty HOME: whatever writes
-- to $HOME (an editor's ide lock above all) then lands in a temp dir that goes with the runner, not in the checkout.
local here = require('helpers/here')

local info = debug.getinfo(1, 'S')
---@cast info -nil
-- spec/helpers/env.lua -> spec -> the nvim config dir -> home/
local home = vim.fn.fnamemodify(here.dir(info, 2), ':h:h')

--- @param extra? table<string, string>
--- @return table<string, string>
local function env(extra)
	-- tempname() hands out a name nothing can take, in this process's own session temp dir, and creates nothing
	local home_dir = vim.fn.tempname()
	vim.fs.mkdir(home_dir, { parents = true })
	return vim.tbl_extend('force', vim.fn.environ(), {
		HOME = home_dir,
		XDG_CONFIG_HOME = home .. '/.config',
		XDG_DATA_HOME = home .. '/.local/share',
		XDG_STATE_HOME = home .. '/.local/state',
		XDG_CACHE_HOME = home .. '/.cache',
	}, extra or {})
end

return env
