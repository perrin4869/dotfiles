local root_markers = require('root_markers')
local yall = require('yall')

local function explicitly_disabled(linter_name)
	return vim.g['lint_enable_' .. linter_name] == false
end

-- nvim-lint has no notion of a project: it runs every linter listed for a filetype, configured here or not
local function root_marker(markers)
	return function(bufnr)
		return vim.fs.root(bufnr, markers()) ~= nil
	end
end

local scopes = {
	-- actionlint parses the file as a GitHub Actions workflow, so it only applies to workflow paths
	actionlint = function(bufnr)
		return vim.api.nvim_buf_get_name(bufnr):find('/%.github/workflows/[^/]+%.ya?ml$') ~= nil
	end,
	eslint_d = root_marker(root_markers.markers.eslint),
	oxlint = root_marker(root_markers.markers.oxlint),
}

local function configured(linter)
	local scope = scopes[linter.name]
	return not scope or scope(vim.api.nvim_get_current_buf())
end

local function add_disable(original_lint_fn)
	return function(...)
		local args = { ... }
		local linter = args[1] -- The first argument is the linter table

		if type(linter) == 'table' and linter.name and explicitly_disabled(linter.name) then
			return nil
		end

		-- Call the original function with all original arguments
		return original_lint_fn(unpack(args))
	end
end

local default_linters_by_ft = {
	lua = { 'luacheck' },
	css = { 'stylelint' },
	dockerfile = { 'hadolint' },
	sh = { 'shellcheck' },
	javascript = { 'eslint_d', 'oxlint' },
	javascriptreact = { 'eslint_d', 'oxlint' },
	typescript = { 'eslint_d', 'oxlint' },
	typescriptreact = { 'eslint_d', 'oxlint' },
	json = { 'jsonlint' },
	yaml = { 'actionlint' },
}
local linters_by_ft = vim.tbl_extend('force', default_linters_by_ft, vim.g.linters_by_ft or {})
local pattern = vim.tbl_keys(linters_by_ft)

yall.deps('lint', 'mason')
yall.pack('lint', 'nvim-lint')
yall.on_load('lint', function()
	local lint = require('lint')

	lint.linters_by_ft = linters_by_ft
	lint.lint = add_disable(lint.lint)
end)

vim.api.nvim_create_autocmd('FileType', {
	group = vim.api.nvim_create_augroup('TryLint', {}),
	pattern = pattern,
	callback = function(args)
		vim.api.nvim_create_autocmd({ 'BufEnter', 'BufWritePost', 'TextChanged' }, {
			buffer = args.buf,
			callback = yall.with('lint')(function()
				require('lint').try_lint(nil, { filter = configured })
			end),
		})
	end,
})
