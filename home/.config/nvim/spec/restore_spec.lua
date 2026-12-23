local assert = require('luassert')
local nvim = require('helpers/nvim')

-- These run in a child Neovim rather than in the spec runner, so what is exercised is the config's own behaviour in a
-- process, not a module borrowed into the runner.
describe('restore', function()
	describe('general', function()
		---@type table<string, function>
		local child

		before_each(function()
			child = nvim.start()
		end)

		after_each(function()
			nvim.stop(child)
		end)

		it('closes a window the matcher names, and runs its hook', function()
			child:exec_lua(
				[[
				vim.cmd('edit a.txt')
				vim.cmd('vnew')
				vim.cmd('file replaced.txt')
				vim.g.target = vim.api.nvim_get_current_win()
				vim.g.restored = false
				require('restore').add_buf_match('replaced%.txt$', function()
					vim.g.restored = true
				end)
			]],
				{}
			)
			child:exec2([[lua require('restore').restore()]], {})
			assert.is_false(child:exec_lua('return vim.api.nvim_win_is_valid(vim.g.target)', {}))
			assert.is_true(child:exec_lua('return vim.g.restored', {}))
		end)

		it('leaves a window it does not match', function()
			child:exec_lua(
				[[
				vim.cmd('edit a.txt')
				vim.cmd('vnew')
				vim.cmd('file kept.txt')
				vim.g.target = vim.api.nvim_get_current_win()
				require('restore').add_buf_match('nothing%.txt$')
			]],
				{}
			)
			child:exec2([[lua require('restore').restore()]], {})
			assert.is_true(child:exec_lua('return vim.api.nvim_win_is_valid(vim.g.target)', {}))
		end)

		it('knows which filetypes hold the window open at quit', function()
			assert.is_true(child:exec_lua([[return require('restore').ft('qf') == true]], {}))
			assert.is_false(child:exec_lua([[return require('restore').ft('lua') == true]], {}))
		end)
	end)

	-- these quit the child themselves, so their block needs no teardown that stops one
	describe('at quit', function()
		---@type table<string, function>
		local child

		before_each(function()
			child = nvim.start()
		end)

		-- the session quit from QuitPre used to run inside the quit, which skips VimLeavePre, so nothing that
		-- stops on exit (pi-ide's server, its lockfile) ran
		it('lets VimLeavePre run when the last window quits', function()
			local marker = vim.fn.tempname()
			child:exec_lua(
				[[
				local path = ...
				vim.api.nvim_create_autocmd('VimLeavePre', {
					callback = function() vim.fn.writefile({ 'fired' }, path) end,
				})
				]],
				{ marker }
			)
			nvim.stop(child)
			assert.is_true(vim.wait(5000, function()
				return vim.fn.filereadable(marker) == 1
			end, 20))
		end)

		-- the session still has to go when the last window quits with only a floating one left behind
		it('quits with a float left behind', function()
			local marker = vim.fn.tempname()
			child:exec_lua(
				[[
				local path = ...
				vim.api.nvim_create_autocmd('VimLeavePre', {
					callback = function() vim.fn.writefile({ 'fired' }, path) end,
				})
				-- a name keeps the window out of the unnamed-buffer ignore list, so the count sees a floating one
				local buf = vim.api.nvim_create_buf(false, true)
				vim.api.nvim_buf_set_name(buf, 'float.txt')
				vim.api.nvim_open_win(buf, false, { relative = 'editor', row = 1, col = 1, width = 5, height = 1 })
				-- quit from the loop, as a session does rather than from inside the call that asks for it
				vim.defer_fn(function() vim.cmd('quit') end, 300)
				]],
				{ marker }
			)
			assert.is_true(vim.wait(5000, function()
				return vim.fn.filereadable(marker) == 1
			end, 20))
		end)
	end)
end)
