local nofile = require('nofile')
local map = require('map').create({ mode = 'n', desc = 'nofile' })

-- <C-o> walks the window's jumplist, which puts back whatever file the window showed before, in a buffer whose
-- content is the plugin's own
vim.api.nvim_create_autocmd({ 'BufWinEnter', 'FileType' }, {
	callback = function(args)
		if nofile.registered(args.buf) then
			map('<C-o>', '<Nop>', { buffer = args.buf, desc = 'no_jump_back' })
		end
	end,
})
