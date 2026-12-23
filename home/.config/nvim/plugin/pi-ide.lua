local yall = require('yall')
yall.pack('pi-ide', 'pi-ide.nvim')
yall.setup('pi-ide')
-- pi only autoconnects to a server that is already listening when it starts
yall.very_lazy('pi-ide')
-- the server starts at VeryLazy, so these keep its commands reachable before that and in a run that fires no UIEnter
for _, name in ipairs({ 'PiIde', 'PiReview', 'PiWalk' }) do
	yall.cmd(name, 'pi-ide')
end

local diff_review = false

-- pi-ide has no option to skip review (ldelossa/pi-ide.nvim#1), so answer with the accepted proposal instead
yall.on_load('pi-ide', function()
	local diff = require('pi-ide.diff')
	local open_blocking = diff.open_blocking
	diff.open_blocking = function(params)
		if diff_review then
			return open_blocking(params)
		end
		return {
			content = { { type = 'text', text = 'FILE_SAVED' }, { type = 'text', text = params.new_file_contents } },
		}
	end

	-- pi-ide reports any named buffer, so entering a pi terminal would replace the last code selection
	local selection = require('pi-ide.selection')
	local update = selection.update
	selection.update = function()
		if vim.bo.buftype ~= '' then
			return
		end
		update()
	end
end)

-- pi-ide 0.6.0 registers :Pi for its own server control, a name the terminal already owns; its verbs move to
-- :PiIde start|stop|status, which keeps pi-ide's completion and hints, and :Pi keeps toggling the terminal
yall.on_load('pi-ide', function()
	local commands = require('pi-ide.commands')
	commands.specs.PiIde = commands.specs.Pi
	commands.specs.Pi = nil
	commands.setup()
	-- the packadd above registered :Pi before this hook ran; pi.nvim registers it again when it loads, so the
	-- wrapper covers the order where pi.nvim loaded first
	-- TODO: drop this toggle and spec/pi_ide_spec.lua once pi-ide names its server verbs :PiIde (ldelossa/pi-ide.nvim#3)
	local toggle = yall.with('pi')(function()
		require('pi').toggle()
	end)
	vim.api.nvim_create_user_command('Pi', toggle, { desc = 'Toggle pi terminal' })
end)

local function set_diff_review(enabled)
	diff_review = enabled
	vim.notify('pi-ide diff review ' .. (enabled and 'enabled' or 'disabled'), vim.log.levels.INFO)
end

vim.api.nvim_create_user_command('PiDiffEnable', function()
	set_diff_review(true)
end, { desc = 'Review pi edits in a diff before they are applied' })
vim.api.nvim_create_user_command('PiDiffDisable', function()
	set_diff_review(false)
end, { desc = 'Apply pi edits without a diff review' })
vim.api.nvim_create_user_command('PiDiffToggle', function()
	set_diff_review(not diff_review)
end, { desc = 'Toggle diff review of pi edits' })
