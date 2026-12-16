local assert = require('luassert')
local here = require('helpers/here')
local nvim = require('helpers/nvim')

local info = debug.getinfo(1, 'S')
---@cast info -nil
-- spec -> the nvim config dir -> .config -> the checkout's home, the directory the children must not be given
local checkout_home = vim.fn.fnamemodify(here.dir(info, 3), ':p')

-- The children used to boot with this checkout as their home, so an editor writing under $HOME, or dying before it
-- cleaned up, left its files in the repo.
describe('the spec child', function()
	it('gets an empty home of its own', function()
		local child = nvim.start()
		local home = child:exec_lua([[return vim.env.HOME]], {})
		local entries = child:exec_lua([[return vim.fn.readdir(vim.env.HOME)]], {})
		nvim.stop(child)
		assert.are.same({}, entries)
		assert.are_not.equal(checkout_home, vim.fn.fnamemodify(home, ':p'))
	end)
end)
