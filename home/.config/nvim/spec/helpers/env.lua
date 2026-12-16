-- Children run against this checkout's config and data, which the XDG vars pin, and get an empty HOME and state dir:
-- whatever writes there (an editor's ide lock, its shada and undo files) then lands in a temp dir that goes with the
-- runner, not in the checkout.
local here = require('helpers/here')

local info = debug.getinfo(1, 'S')
---@cast info -nil
-- spec/helpers/env.lua -> spec -> the nvim config dir -> home/
local home = vim.fn.fnamemodify(here.dir(info, 2), ':h:h')

-- tempname() hands out a name nothing can take, in this process's own session temp dir, and creates nothing
local function scratch()
	local dir = vim.fn.tempname()
	vim.fs.mkdir(dir, { parents = true })
	return dir
end

--- @param extra? table<string, string>
--- @return table<string, string>
local function env(extra)
	return vim.tbl_extend('force', vim.fn.environ(), {
		HOME = scratch(),
		XDG_CONFIG_HOME = home .. '/.config',
		XDG_DATA_HOME = home .. '/.local/share',
		XDG_STATE_HOME = scratch(),
		XDG_CACHE_HOME = scratch(),
	}, extra or {})
end

return env
