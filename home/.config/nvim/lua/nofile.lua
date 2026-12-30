local M = {}

--- buftypes whose content has no file behind it, unlike help and nowrite
---@type table<string, boolean>
local buftypes = { nofile = true, quickfix = true, prompt = true }
--- filetypes plugins register, whose buffers have no file behind them
---@type table<string, boolean>
local filetypes = {}

--- @param ft string
function M.add_ft(ft)
	filetypes[ft] = true
end

--- @param bufnr integer
--- @return boolean # whether the buffer's content is the plugin's own, not a file on disk
function M.registered(bufnr)
	return buftypes[vim.bo[bufnr].buftype] == true or filetypes[vim.bo[bufnr].filetype] == true
end

return M
