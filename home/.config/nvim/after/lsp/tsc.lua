-- under after/ because nvim-lspconfig's lsp/tsc.lua is merged over this config's lsp/
return {
	settings = {
		['js/ts'] = {
			-- each lens takes a line of its own, and most reference lenses say "0 references"
			referencesCodeLens = { enabled = false },
			implementationsCodeLens = {
				showOnInterfaceMethods = false,
				showOnAllClassMethods = false,
			},
		},
	},
}
