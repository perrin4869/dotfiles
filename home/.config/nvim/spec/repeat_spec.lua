local assert = require('luassert')
local nvim = require('helpers/nvim')

-- The `.` mapping replays the last CmdAtom, so each case feeds keys to a child Neovim and reads the line back.
describe('repeat', function()
	---@type table<string, function>
	local child

	before_each(function()
		-- a state directory of its own: the shared one holds the session the previous child saved, and restoring it
		-- leaves the child in whatever buffer that session ended on
		child = nvim.start({ env = { XDG_STATE_HOME = vim.fn.tempname() } })
		-- an edit no plugin announces, the way the ones vim-repeat carried used to
		child:exec_lua(
			[[
			vim.keymap.set('n', 'gX', function()
				vim.api.nvim_set_current_line(vim.api.nvim_get_current_line() .. 'X')
			end)
		]],
			{}
		)
	end)

	after_each(function()
		nvim.stop(child)
	end)

	---@param text string  the line to start from
	---@param keys string  what to type, `.` included
	---@param want string  the line it should leave behind
	local function feed(text, keys, want)
		child:exec_lua(
			([[
			vim.api.nvim_set_current_buf(vim.api.nvim_create_buf(true, false))
			vim.fn.setline(1, %q)
		]]):format(text),
			{}
		)
		child:input(keys)
		child:exec_lua(([[vim.wait(500, function() return vim.fn.getline(1) == %q end)]]):format(want), {})
		assert.equal(want, child:exec_lua('return vim.api.nvim_get_current_line()', {}))
	end

	it('repeats an edit a mapping made', function()
		feed('a', 'gX.', 'aXX')
	end)

	it('repeats a mapping edit once per count', function()
		feed('a', 'gX2.', 'aXXX')
	end)

	it('keeps the count the edit was made with', function()
		feed('abcdefghij', '3x.', 'ghij')
	end)

	it('replaces that count with the one given', function()
		feed('', '3iX<Esc>2.', 'XXXXX')
	end)

	it('repeats a builtin change', function()
		feed('abcdef', 'x2.', 'def')
	end)

	it('repeats the edit undone before it', function()
		feed('a', 'iabc<Esc>u.', 'abca')
	end)
end)
