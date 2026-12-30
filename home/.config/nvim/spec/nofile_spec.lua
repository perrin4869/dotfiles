local assert = require('luassert')
local nvim = require('helpers/nvim')

describe('nofile', function()
	---@type table<string, function>
	local child

	before_each(function()
		child = nvim.start()
	end)

	after_each(function()
		nvim.stop(child)
	end)

	it('takes <C-o> away where no file is behind the buffer', function()
		local got = nvim.fixture(child, 'nofile/check.lua')
		assert.equal('', got.file)
		assert.equal('', got.help)
		assert.equal('<Nop>', got.nofile)
		assert.equal('', got.plain_terminal)
		assert.equal('<Nop>', got.pi)
		assert.equal('<Nop>', got.claude)
		assert.equal('<Nop>', got.floaterm)
	end)
end)
