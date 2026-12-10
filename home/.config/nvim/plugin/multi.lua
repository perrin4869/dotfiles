-- Neovim >= 0.13 has multicursor built in, see `:h multicursor`.
-- Core defaults kept as-is: Q, [count]Q, {Visual}Q, <C-LeftMouse>, CTRL-L, gQ, ]C, [C, q=.
local map = require('map').create({
	desc = 'multicursor',
})
local multicursor = vim.api.nvim_create_namespace('nvim.multicursor')

-- Leave a cursor at the current position and move to the line above/below,
-- so repeated presses extend a column of cursors (à la Sublime/VSCode).
local function add_vertical_cursor(dir)
	return function()
		local win = vim.api.nvim_get_current_win()
		local buf = vim.api.nvim_win_get_buf(win)
		local cursor = vim.api.nvim_win_get_cursor(win)
		local target = cursor[1] + dir
		if target < 1 or target > vim.api.nvim_buf_line_count(buf) then
			return
		end
		vim.api.nvim_buf_set_extmark(buf, multicursor, cursor[1] - 1, cursor[2], {})
		vim.api.nvim_win_set_cursor(win, { target, cursor[2] })
	end
end

map({ 'n', 'x' }, '<c-up>', add_vertical_cursor(-1), 'add_cursor_up')
map({ 'n', 'x' }, '<c-down>', add_vertical_cursor(1), 'add_cursor_down')

-- Leave a cursor on the match under the cursor and step to the next one, so
-- repeated presses walk the set instead of reseeding it.
local function add_match_cursor()
	local buf = vim.api.nvim_get_current_buf()
	local word = vim.fn.expand('<cword>')
	if word == '' then
		return
	end
	local pattern = [[\V\<]] .. word .. [[\>]]
	vim.fn.setreg('/', pattern)
	local cursor = vim.api.nvim_win_get_cursor(0)
	if vim.fn.match(vim.api.nvim_get_current_line(), pattern, cursor[2]) == cursor[2] then
		vim.api.nvim_buf_set_extmark(buf, multicursor, cursor[1] - 1, cursor[2], {})
	end
	-- a match at the cursor is skipped, so this steps to the next one and stops at the end
	vim.fn.search(pattern, 'W')
end

map('n', '<C-n>', add_match_cursor, 'add_match_cursor')
map('n', '<C-S-n>', 'zq*', 'add_all_match_cursors')
