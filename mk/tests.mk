FAIL := ❌
PASS := ✅

define test_targets
@missing=0; \
$(foreach t,$(1), \
	if [ -z "$($(t)_target)" ]; then \
		echo "$(FAIL) Missing target variable: $(t)_target"; \
		missing=1; \
	fi; \
	for f in $(call escape_par,$($(t)_target)); do \
		if [ ! -e "$$f" ]; then \
			echo "$(FAIL) Missing: $(t) - $$f"; \
			missing=1; \
		else \
			echo "$(PASS) Found: $(t) - $$f"; \
		fi; \
	done; ) \
exit $$missing
endef

.PHONY: test-build
test-build: $(TARGETS)
	$(call test_targets,$^)

.PHONY: test-make
test-make:
	@$(MAKE) --dry-run --no-print-directory >/dev/null && echo "$(PASS) makefiles parse cleanly"

# shell scripts in the repo, discovered from their shebang; vendored completions and test fixtures are excluded
SHELLCHECK_FILES = $(shell git grep -lE '^#!/(bin/(sh|bash)|usr/bin/env (sh|bash))' | grep -vE '^(home/\.git_ps1|home/\.git-completion)\.bash$$|fixtures/')

.PHONY: test-shellcheck
test-shellcheck:
	@shellcheck $(SHELLCHECK_FILES) && echo "$(PASS) shellcheck finds no issues"

# typos walks the tree, so _typos.toml carries what it has to see, hidden paths included, and CI reads the same file
.PHONY: test-spellcheck
test-spellcheck:
	@typos && echo "$(PASS) typos finds no issues"

.PHONY: test-mbake
test-mbake:
	@mbake format --check Makefile mk/*.mk && echo "$(PASS) mbake finds no formatting problems"

.PHONY: test-install-targets
test-install-targets: $(INSTALL_TARGETS)
	$(call test_targets,$^)

.PHONY: check-submodule-mismatch
check-submodule-mismatch:
	@mismatch=0; \
	while read -r key path; do \
		name=$$(echo "$$key" | cut -d. -f2- | rev | cut -d. -f2- | rev); \
		if [ "$$name" != "$$path" ]; then \
			echo "Mismatch: Name='$$name' != Path='$$path'"; \
			mismatch=1; \
		fi; \
	done < <(git config --file .gitmodules --get-regexp '\.path'); \
	if [ "$$mismatch" -ne 0 ]; then exit 1; fi
	@echo "$(PASS) no .gitmodules path mismatch"

.PHONY: test-ibus-config
test-ibus-config:
	@dconf dump /desktop/ibus/ | cmp -s - ${DCONF}/ibus.dconf
	@dconf dump /org/freedesktop/ibus/ | cmp -s - ${DCONF}/ibus-engine.dconf
	@echo "$(PASS) ibus configuration present"

.PHONY: test-interface-config
test-interface-config:
	@# other keys in this dir are machine-specific, so check only the ones we set
	@while IFS== read -r key value; do \
		if [ "$$(dconf read /org/gnome/desktop/interface/$$key)" != "$$value" ]; then \
			echo "$(FAIL) interface $$key is not $$value"; \
			exit 1; \
		fi; \
	done < <(grep = ${DCONF}/interface.dconf)
	@echo "$(PASS) gtk interface configuration present"

.PHONY: test-cron
test-cron:
	@if ! crontab -l 2>/dev/null | cmp -s - $(CRONTAB_SRC); then \
		echo "$(FAIL) cron contents do not match"; \
		exit 1; \
	fi
	@echo "$(PASS) crontab matches"

.PHONY: test-dirs
test-dirs:
	@missing=0; \
	for dir in $(dirs); do \
		if [ ! -d "$$dir" ]; then \
			echo "$(FAIL) dir $$dir does not exist or is not a directory"; \
			missing=1; \
		else \
			echo "$(PASS) dir $$dir exists"; \
		fi; \
	done; \
	exit $$missing

.PHONY: test-fonts
test-fonts:
	@fc-list | grep -qi Iosevka.ttc || { \
		echo "$(FAIL) Iosevka not found in fontconfig cache"; \
		exit 1; \
		}
	@echo "$(PASS) Iosevka present"

# $1 boots neovim; it must print nothing
define nvim_boots_quietly
err=$$($(1) 2>&1); \
if [ -n "$$err" ]; then \
	echo "$$err"; exit 1; \
fi
endef

# the nvim tree links into the vim one, over and into the packs, so a moved file leaves links dangling
.PHONY: test-symlinks
test-symlinks:
	@broken=$$(git ls-files -s -- home/.config/nvim home/.config/vim home/.local/share/nvim home/.local/bin \
		| awk '$$1 == "120000" { print $$4 }' \
		| while IFS= read -r p; do [ -e "$$p" ] || echo "$$p"; done); \
	if [ -n "$$broken" ]; then echo "$$broken"; exit 1; fi
	@echo "$(PASS) every vim and nvim symlink resolves"

.PHONY: test-neovim
test-neovim:
	@$(call nvim_boots_quietly,NVIM_NOEXRC=1 nvim --headless +qa)
	@echo "$(PASS) neovim boots cleanly"

# the build boots this checkout's config before anything is stowed, so the config must need nothing from $HOME
bare_home := .tmp/bare-home
.PHONY: test-neovim-bare-home
test-neovim-bare-home:
	@mkdir -p $(bare_home)
	@$(call nvim_boots_quietly,HOME=$(CURDIR)/$(bare_home) $(NVIM) --headless +qa)
	@echo "$(PASS) neovim boots cleanly from an empty HOME"

.PHONY: test-neovim-cmds
test-neovim-cmds:
	@NVIM_NOEXRC=1 nvim --headless --cmd 'luafile $(UTILS)/test_nvim_cmds.lua' \
		&& echo "$(PASS) lazy-loaded commands match their plugins"

# busted and nlua live in ./.luarocks, never installed system-wide; nlua requires Lua 5.1, which is also what luarocks
# then uses to run busted, while the specs' vim calls happen inside Neovim through nlua's own runner
LUAROCKS_CONFIG := .luarocks/config-5.1.lua

$(LUAROCKS_CONFIG):
	$(call require,luarocks)
	luarocks init --local --lua-version 5.1

# the specs run in nlua, a child of busted that only inherits the environment: export what `luarocks path` prints
.PHONY: test-nvim-spec
test-nvim-spec: $(LUAROCKS_CONFIG)
	@# spec children get a throwaway home, which Neovim keeps in its temp dir: under .tmp, not in the system one
	@mkdir -p .tmp
	@eval "$$(luarocks path)" && TMPDIR=$(CURDIR)/.tmp luarocks test && echo "$(PASS) the nvim specs pass"

.PHONY: test-stylua
# stylua only picks up *.lua by itself, and .busted, .luacheckrc and the rockspec are Lua too; .styluaignore holds the
# trees whose own projects format them
test-stylua:
	@stylua --check -a . -g '*.lua' -g '*.rockspec' -g '.busted' -g '.luacheckrc' \
		&& echo "$(PASS) stylua finds no formatting problems"

.PHONY: test-lua-types
# .emmyrc.check.json lists the library that lazydev provides per file in the editor; with HOME set to
# the repo's home, Neovim reports this checkout's pack dir rather than the installed one
test-lua-types: $(emmylua_check_target)
	@eval "$$($(NVIM) -l $(UTILS)/lua_check_paths.lua)" && \
		$(emmylua_check_target) home/.config/nvim -c .emmyrc.check.json --severity warn --warnings-as-errors \
		&& echo "$(PASS) emmylua_check finds no type problems"

.PHONY: test-pi
test-pi:
	@$(UTILS)/test_pi $(abspath $(pi_target)) && echo "$(PASS) pi starts cleanly with its packages"

.PHONY: test
test: \
	check-submodule-mismatch \
	test-make \
	test-shellcheck \
	test-mbake \
	test-dirs \
	test-install-targets \
	test-ibus-config \
	test-interface-config \
	test-cron \
	test-fonts \
	test-symlinks \
	test-neovim \
	test-neovim-bare-home \
	test-neovim-cmds \
	test-nvim-spec \
	test-lua-types \
	test-pi
