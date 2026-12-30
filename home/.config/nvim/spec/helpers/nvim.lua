-- A child Neovim per spec, through yo-dawg: it boots the config under test with its plugins, not the machine's, and
-- the one flag keeps a throwaway process from writing swap files.
local yd = require('yo-dawg')
local child_env = require('helpers/env')
local here = require('helpers/here')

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

--- Runs a fixture in the child and returns what it returned. The path is relative to the fixtures directory, which sits
--- beside the spec; getinfo level 2 walks past this helper to the spec that called it.
--- @param child table<string, function>
--- @param path string path relative to the fixtures directory
--- @return any what the fixture returned
function M.fixture(child, path)
	local info = debug.getinfo(2, 'S')
	---@cast info -nil
	return child:exec_lua('return dofile(...)', { here.dir(info) .. '/fixtures/' .. path })
end

return M
