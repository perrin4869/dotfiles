local assert = require('luassert')
local nvim = require('helpers/nvim')

describe('scrolloffpad', function()
	---@type table<string, function>
	local child

	before_each(function()
		child = nvim.start()
	end)

	after_each(function()
		nvim.stop(child)
	end)

	it('pads the end of a file but not a terminal', function()
		assert.equal(1, child:exec_lua([[return vim.wo.scrolloffpad]], {}))
		child:exec_lua([[vim.cmd('terminal sleep 30')]], {})
		assert.equal(0, child:exec_lua([[return vim.wo.scrolloffpad]], {}))
	end)

	it('pads the window again when the terminal makes way for a file', function()
		child:exec_lua(
			[[
			vim.cmd('terminal sleep 30')
			vim.cmd('edit ' .. vim.fn.tempname())
		]],
			{}
		)
		assert.equal(1, child:exec_lua([[return vim.wo.scrolloffpad]], {}))
	end)
end)
