local function here()
	return vim.fn.maparg('<C-o>', 'n', false, true).rhs or ''
end

-- a file and help are files on disk
vim.cmd('edit a.txt')
local file = here()
vim.cmd('help')
local help = here()

-- a nofile buffer loses it: a scratch buffer opened in a window fires BufWinEnter
local panel = vim.api.nvim_create_buf(false, true)
vim.api.nvim_buf_set_name(panel, 'panel.txt')
vim.api.nvim_open_win(panel, true, { relative = 'editor', row = 1, col = 1, width = 20, height = 5 })
local nofile = here()
vim.api.nvim_win_close(vim.api.nvim_get_current_win(), true)

-- a terminal this config does not own keeps the key: termopen it hidden, then show it, so BufWinEnter sees
-- buftype=terminal rather than the empty buffer a :terminal shows first
local term = vim.api.nvim_create_buf(false, false)
vim.api.nvim_open_term(term, {})
vim.api.nvim_open_win(term, true, { relative = 'editor', row = 1, col = 1, width = 20, height = 5 })
local plain_terminal = here()
vim.api.nvim_win_close(vim.api.nvim_get_current_win(), true)

-- each of the config's terminals loses it: setting the filetype fires FileType
local function terminal(ft)
	local buf = vim.api.nvim_create_buf(true, false)
	vim.api.nvim_set_current_buf(buf)
	vim.bo[buf].filetype = ft
	return here()
end

return {
	file = file,
	help = help,
	nofile = nofile,
	plain_terminal = plain_terminal,
	pi = terminal('pi_terminal'),
	claude = terminal('claudecode'),
	floaterm = terminal('Floaterm'),
}
