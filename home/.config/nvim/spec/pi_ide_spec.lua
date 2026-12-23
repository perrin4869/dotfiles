local assert = require('luassert')
local nvim = require('helpers/nvim')

describe('plugin/pi-ide.lua', function()
	---@type table<string, function>
	local child

	before_each(function()
		child = nvim.start()
		-- a headless child fires no UIEnter, so the lazy plugins wait for the event by hand
		child:exec_lua([[vim.api.nvim_exec_autocmds('User', { pattern = 'VeryLazy' })]], {})
	end)

	after_each(function()
		nvim.stop(child)
	end)

	-- pi-ide 0.6.0 registers :Pi for its server control, which is the name the terminal's command already has
	it('leaves :Pi to the terminal and moves pi-ide verbs to :PiIde', function()
		assert.is_true(child:exec_lua(
			[[
			return vim.wait(5000, function() return package.loaded['pi-ide.commands'] ~= nil end, 20)
			]],
			{}
		))
		assert.equal('Toggle pi terminal', child:exec_lua([[return vim.api.nvim_get_commands().Pi.desc]], {}))
		assert.equal('pi-ide server and connection', child:exec_lua([[return vim.api.nvim_get_commands().PiIde.desc]], {}))
		assert.same({ 'start', 'stop', 'status' }, child:exec_lua([[return vim.fn.getcompletion('PiIde ', 'cmdline')]], {}))
	end)
end)
