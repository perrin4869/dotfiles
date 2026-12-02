-- Nvim 0.13 reports every user action as a CmdAtom, so `.` can repeat edits that plugins would otherwise have to
-- announce with vim-repeat; see `:h excalibur`.
local map = require('map').create({ desc = 'repeat' })
local multicursor = vim.api.nvim_create_namespace('nvim.multicursor')

--- The last edit of the session. Undo and redo land on an undo state the buffer has already seen.
---@type vim.event.cmdatom.data?
local last

vim.api.nvim_create_autocmd('CmdAtom', {
	callback = function(ev)
		local atom = ev.data
		local seen = vim.b[ev.buf].maxseq or 0
		vim.b[ev.buf].maxseq = math.max(seen, atom.undoseq or 0)
		if atom.changed and (atom.undoseq or 0) > seen and atom.lhs ~= '.' then
			last = atom
		end
	end,
})

map('n', '.', function()
	-- a multicursor edit cascades through the builtin `.`
	if #vim.api.nvim_buf_get_extmarks(0, multicursor, 0, -1, { limit = 1 }) > 0 then
		vim.api.nvim_feedkeys('.', 'n', false)
		return
	end
	local user = vim.v.count
	-- CmdAtom is deferred; schedule the replay, in case `.` follows an edit
	vim.schedule(function()
		if not last then
			return
		end
		local keys = last.keys
		if not keys then
			for _ = 1, math.max(user, 1) do
				vim.api.nvim_feedkeys(last.lhs, 'm', false)
			end
			return
		end
		local count = keys:match('^%d+')
		if count then
			-- the keys carry the edit's count on the front, and a count given to `.` replaces it, as the builtin does
			local replaced = user > 0 and tostring(user) or count
			vim.api.nvim_feedkeys(replaced .. keys:sub(#count + 1), 'n', false)
			return
		end
		for _ = 1, math.max(user, 1) do
			vim.api.nvim_feedkeys(keys, 'n', false)
		end
	end)
end, 'last edit')
