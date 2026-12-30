local yall = require('yall')
yall.on_bufreadpre(function()
	vim.api.nvim_create_autocmd('FileType', {
		once = true,
		group = vim.api.nvim_create_augroup('Initialize_lazydev', {}),
		pattern = (vim.lsp.config --[[@as table<string, vim.lsp.Config>]])['emmylua_ls'].filetypes,
		callback = function()
			vim.cmd.packadd('lazydev.nvim')
			-- vim.uv types come with $VIMRUNTIME (lua/uv/_meta.lua), which lazydev always adds; each library here loads
			-- only in files with its words or a require of its module
			local spec = vim.fn.stdpath('config') .. '/spec'
			require('lazydev').setup({
				library = {
					{ path = spec .. '/libs/yo-dawg.nvim/lua', mods = { 'yo-dawg' } },
					{ path = spec .. '/libs/busted/library', words = { 'describe' } },
					{ path = spec .. '/libs/luassert/library', mods = { 'luassert' } },
					{ path = 'nvim-lspconfig/lua/lspconfig/types/lsp', words = { 'lspconfig%.settings%.' } },
				},
			})

			vim.lsp.enable('emmylua_ls')
		end,
	})
end)
