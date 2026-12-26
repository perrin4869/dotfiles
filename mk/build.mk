get_version = $(shell cat $(EXTERNAL_VERSIONS)/$(1) | sed 's/^v//')

define mason_package
# sometimes the $1 argument does not match the bin name, as is the case with tree-sitter-cli (tree-sitter is the binary name)
$(eval $1_package_yaml = $(MASON_REGISTRY_ROOT)/packages/$1/package.yaml)
$(eval $1_target = $(MASON_ROOT)/bin/$(shell yq ".bin|to_entries[0].key" < $($1_package_yaml)))
# https://www.gnu.org/software/make/manual/make.html#Prerequisite-Types
$($1_target): $($1_package_yaml) | dirs
	$(call require,nvim)
	@# avoid needing telescope-fzf-native built by disabling telescope
	DEFER_DISABLE_TELESCOPE=true $(NVIM) --headless -c "MasonInstall $1" -c q
	@# mason cquits when the install fails, but a config that breaks before the command runs still exits cleanly with
	@# nothing installed
	@test -x $$@ || { echo "MasonInstall $1 left nothing at $$@"; exit 1; }
	@# MasonInstall leaves the binary it installed alone, so a package.yaml newer than it would reinstall on every run;
	@# touch it only in that state, leaving an up-to-date package's mtime as it is
	@if [ -e $$@ ] && [ $$< -nt $$@ ]; then touch $$@; fi
$1: $($1_target)
endef

submodules_paths = $(shell cat .gitmodules | grep "path =" | cut -d ' ' -f3)
submodules_target = $(addsuffix /.git, $(submodules_paths))
$(submodules_target) &:
	$(call require,git)
	git submodule update --init --recursive
# Alternatively, to initialize individually (notice we are replacing /.git with an empty string):
# $(submodules_target):
# 	git submodule update --init --recursive $(@:/.git=)

.PHONY: submodules
submodules:
	$(call require,git)
	git submodule update --init --recursive

.PHONY: mpv-mpris
mpv-mpris_target = $(MPV_MPRIS_ROOT)/mpris.so
$(eval $(call git_submodule,mpv-mpris,$(MPV_MPRIS_ROOT)))
$(mpv-mpris_target): $(mpv-mpris_head_file)
	$(call require,$(CC))
	$(MAKE) -C $(MPV_MPRIS_ROOT)
	@touch $(mpv-mpris_target)
mpv-mpris: $(mpv-mpris_target)

.PHONY: xwinwrap
xwinwrap_target = $(XWINWRAP_ROOT)/xwinwrap
$(eval $(call git_submodule,xwinwrap,$(XWINWRAP_ROOT)))
$(xwinwrap_target): $(xwinwrap_head_file)
	$(call require,$(CC))
	$(MAKE) -C $(XWINWRAP_ROOT)
# unmaintained upstream ignores nothing, and git status run inside the submodule, as pi-rewind does, skips .gitmodules
xwinwrap_excluded = .git/modules/$(XWINWRAP_ROOT)/info/xwinwrap-excluded
# make sees files, not their contents, so this stamp beside info/exclude stands for the line in it
$(xwinwrap_excluded): | $(xwinwrap_head_file)
	grep -qxF /xwinwrap $(@D)/exclude 2>/dev/null || echo /xwinwrap >> $(@D)/exclude
	touch $@
xwinwrap: $(xwinwrap_target) $(xwinwrap_excluded)

.PHONY: acpilight
acpilight_target = $(ACPILIGHT_ROOT)/xbacklight
$(eval $(call git_submodule,acpilight,$(ACPILIGHT_ROOT)))
# no build step - just ensure submodule
$(acpilight_target): $(acpilight_head_file)
acpilight: $(acpilight_target)

i3status-config-template := home/.config/i3status/config.template
i3status-config          := home/.config/i3status/config
amd-cpu-temperature-path := /sys/class/hwmon/hwmon2/temp1_input

.PHONY: i3status
# Check if on amd
ifeq ($(wildcard $(amd-cpu-temperature-path)),)
cpu-temperature-device-file-path :=
else
cpu-temperature-device-file-path := path = \"$(amd-cpu-temperature-path)\"\n
endif
$(i3status-config): $(i3status-config-template)
	$(call require,awk)
	@awk ' \
		/^\s*cpu_temperature\s+[0-9]+\s*{/ { print; if ("$(cpu-temperature-device-file-path)" != "") printf "    $(cpu-temperature-device-file-path)"; next } \
		{ print }' \
		"$(i3status-config-template)" > "$(i3status-config)"
i3status_target = $(i3status-config)
i3status: $(i3status_target)

.PHONY: ccls
ccls_target = $(CCLS_ROOT)/Release/ccls
$(eval $(call git_submodule,ccls,$(CCLS_ROOT)))
$(ccls_target): $(ccls_head_file)
	$(call require,$(CMAKE))
	cd $(CCLS_ROOT) && \
		$(CMAKE) -H. -BRelease -DCMAKE_BUILD_TYPE=Release && \
		$(CMAKE) --build Release
ccls: $(ccls_target)

foo:
	echo $(nerdfonts_source)

nerdfonts_version = $(call get_version,nerdfonts)
nerdfonts_source = $(FONTS)/NerdFontsSymbolsOnly-$(nerdfonts_version).tar.xz
$(nerdfonts_source):
	$(call require,wget)
	wget https://github.com/ryanoasis/nerd-fonts/releases/download/v$(nerdfonts_version)/NerdFontsSymbolsOnly.tar.xz -O $(nerdfonts_source)

.PHONY: nerd_fonts
nerd_fonts_target = $(NERD_FONTS)/SymbolsNerdFont-Regular.ttf $(NERD_FONTS)/SymbolsNerdFontMono-Regular.ttf
$(nerd_fonts_target) &: $(nerdfonts_source)
	tar xvJf $< --one-top-level=$(NERD_FONTS) -m
nerd_fonts: $(nerd_fonts_target)

.PHONY: iosevka
iosevka_version = $(call get_version,iosevka)
iosevka_source = $(FONTS)/SuperTTC-Iosevka-$(iosevka_version).zip
$(iosevka_source):
	$(call require,wget)
	wget https://github.com/be5invis/Iosevka/releases/download/v$(iosevka_version)/SuperTTC-Iosevka-$(iosevka_version).zip -P $(FONTS)
iosevka_target = $(FONTS)/Iosevka.ttc
$(iosevka_target): $(iosevka_source)
	$(call require,unzip)
	unzip -o -d $(FONTS) $<
	@touch $@
iosevka: $(iosevka_target)

.PHONY: carapace
carapace_version = $(call get_version,carapace)
carapace_arch = $(shell case $$(uname -m) in \
	x86_64$(CP) echo amd64 ;; \
	i386|i686$(CP) echo 386 ;; \
	aarch64|arm64$(CP) echo arm64 ;; \
	*$(CP) echo unknown ;; \
	esac)
carapace_archive = carapace-bin_$(carapace_version)_linux_$(carapace_arch).tar.gz
$(VENDOR)/$(carapace_archive):
	$(call require,wget)
	wget https://github.com/carapace-sh/carapace-bin/releases/download/v$(carapace_version)/$(carapace_archive) -P $(VENDOR)
carapace_target = $(VENDOR)/carapace/carapace
$(carapace_target): $(VENDOR)/$(carapace_archive)
	mkdir -p $(VENDOR)/carapace
	tar xvzf $< -C $(VENDOR)/carapace
	@touch $@
carapace: $(carapace_target)

.PHONY: emmylua_check
emmylua_check_version = $(call get_version,emmylua_check)
# x86_64 is a static musl build, so it doesn't depend on the system's libraries
emmylua_check_platform = $(shell case $$(uname -m) in \
	x86_64$(CP) echo linux-musl ;; \
	aarch64|arm64$(CP) echo linux-aarch64-glibc.2.17 ;; \
	*$(CP) echo unknown ;; \
	esac)
# upstream asset name has no version, so add one to fetch it again on bumps
emmylua_check_archive = emmylua_check-$(emmylua_check_version)-$(emmylua_check_platform).tar.gz
$(VENDOR)/$(emmylua_check_archive):
	$(call require,wget)
	wget https://github.com/EmmyLuaLs/emmylua-analyzer-rust/releases/download/$(emmylua_check_version)/emmylua_check-$(emmylua_check_platform).tar.gz -O $@
emmylua_check_target = $(VENDOR)/emmylua_check/emmylua_check
$(emmylua_check_target): $(VENDOR)/$(emmylua_check_archive)
	mkdir -p $(@D)
	tar xzf $< -C $(@D)
	@touch $@
emmylua_check: $(emmylua_check_target)

.PHONY: yubikey-touch-detector
# release binaries link gpgme 1.x (libgpgme.so.11), so build against the system's gpgme
yubikey-touch-detector_target = $(YUBIKEY_TOUCH_DETECTOR_ROOT)/yubikey-touch-detector
$(eval $(call git_submodule,yubikey-touch-detector,$(YUBIKEY_TOUCH_DETECTOR_ROOT)))
$(yubikey-touch-detector_target): $(yubikey-touch-detector_head_file)
	$(call require,go)
	cd $(YUBIKEY_TOUCH_DETECTOR_ROOT) && go build -trimpath -o $(@F) .
	@touch $@
yubikey-touch-detector: $(yubikey-touch-detector_target)

.PHONY: pi
pi_version = $(call get_version,pi)
pi_arch = $(shell case $$(uname -m) in \
	x86_64$(CP) echo x64 ;; \
	aarch64|arm64$(CP) echo arm64 ;; \
	*$(CP) echo unknown ;; \
	esac)
# upstream asset name has no version, so add one to rebuild on bumps
pi_archive = pi-$(pi_version)-linux-$(pi_arch).tar.gz
$(VENDOR)/$(pi_archive):
	$(call require,wget)
	wget https://github.com/earendil-works/pi/releases/download/v$(pi_version)/pi-linux-$(pi_arch).tar.gz -O $@
pi_target = $(VENDOR)/pi/pi
$(pi_target): $(VENDOR)/$(pi_archive)
	rm -rf $(VENDOR)/pi
	tar xvzf $< -C $(VENDOR)
	@touch $@
pi: $(pi_target)

.PHONY: rtk
rtk_version = $(call get_version,rtk)
rtk_arch = $(shell case $$(uname -m) in \
	x86_64$(CP) echo x86_64 ;; \
	aarch64|arm64$(CP) echo aarch64 ;; \
	*$(CP) echo unknown ;; \
	esac)
# upstream asset name has no version, so add one to rebuild on bumps
rtk_archive = rtk-$(rtk_version)-$(rtk_arch)-unknown-linux-musl.tar.gz
$(VENDOR)/$(rtk_archive):
	$(call require,wget)
	wget https://github.com/rtk-ai/rtk/releases/download/v$(rtk_version)/rtk-$(rtk_arch)-unknown-linux-musl.tar.gz -O $@
rtk_target = $(VENDOR)/rtk/rtk
$(rtk_target): $(VENDOR)/$(rtk_archive)
	mkdir -p $(VENDOR)/rtk
	tar xvzf $< -C $(VENDOR)/rtk
	@touch $@
rtk: $(rtk_target)

# the skills CLI and dev tooling for the npm workspaces; keep pi-coding-agent at .external_versions/pi
node_modules: package-lock.json
	npm ci --ignore-scripts
	@touch $@

# skills that `npx skills add` (run from home/) locked; the restore skips present skills, so --force applies lock changes
# a CLI upgrade that changes the lock format needs one --no-frozen-lockfile run to rewrite home/skills-lock.json
.PHONY: skills
skills_target := .skills.installed
$(skills_target): home/skills-lock.json node_modules
	cd home && DISABLE_TELEMETRY=1 npx --no -- skills experimental_install --force --frozen-lockfile
	@touch $@
skills: $(skills_target)

# the lock records the ref (main) and the commit it resolved to, so this moves the commit to the ref's head
.PHONY: skills-update
skills-update: node_modules
	cd home && DISABLE_TELEMETRY=1 npx --no -- skills update -p -y

.PHONY: atuin
atuin_target = $(ATUIN_ROOT)/target/release/atuin
$(eval $(call git_submodule,atuin,$(ATUIN_ROOT)))
$(atuin_target): $(atuin_head_file)
	$(call require,cargo)
	cargo build --manifest-path $(ATUIN_ROOT)/crates/atuin/Cargo.toml --release
	@touch $(atuin_target)
atuin: $(atuin_target)

.PHONY: sesh
sesh_target = $(SESH_ROOT)/sesh
$(eval $(call git_submodule,sesh,$(SESH_ROOT)))
$(sesh_target): $(sesh_head_file)
	$(call require,go)
	cd $(SESH_ROOT) && go build -trimpath -o $(@F) .
	@touch $@
sesh: $(sesh_target)

.PHONY: avante
avante_target = $(addprefix $(AVANTE_ROOT)/lua/,avante_acp.so  avante_html2md.so  avante_llm.so  avante_repo_map.so  avante_templates.so  avante_tokenizers.so)
$(eval $(call git_submodule,avante,$(AVANTE_ROOT)))
$(avante_target): $(avante_head_file)
	$(call require,cargo)
	$(MAKE) -C $(AVANTE_ROOT)
	@touch $(avante_target)
avante: $(avante_target)

.PHONY: coursier
coursier_version = $(call get_version,coursier)
coursier_builder = $(COURSIER_ROOT)/coursier-builder-$(coursier_version)
$(coursier_builder):
	$(call require,wget)
	mkdir -p $(dir $(coursier_builder))
	wget https://github.com/coursier/coursier/releases/download/v$(coursier_version)/coursier -O $(coursier_builder)
	chmod +x $(coursier_builder)
coursier_target = $(COURSIER_ROOT)/coursier
$(coursier_target): $(coursier_builder)
	mkdir -p $(COURSIER_ROOT)/cache
	COURSIER_CACHE="$(COURSIER_ROOT)/cache" sh $(coursier_builder) bootstrap \
		       "io.get-coursier::coursier-cli:$(coursier_version)" \
		       --no-default \
		       -r central \
		       -r typesafe:ivy-releases \
		       -f -o "$(coursier_target)" \
		       --standalone
coursier: $(coursier_target)

.PHONY: metals
metals_version = $(call get_version,metals)
metals_target = $(METALS_ROOT)/metals-$(metals_version)
metals_bin = home/.local/bin/metals
$(metals_target): $(coursier_target)
	mkdir -p $(METALS_ROOT)
	$(coursier_target) bootstrap \
		--java-opt -XX:+UseG1GC \
		--java-opt -XX:+UseStringDeduplication \
		--java-opt -Xss4m \
		--java-opt -Xms100m \
		org.scalameta:metals_2.13:$(metals_version) -o $(metals_target) -f
	chmod +x $(metals_target)
$(metals_bin): $(metals_target)
	ln -sf ../../../$(metals_target) $(metals_bin)
metals: $(metals_bin)

fzf_target = $(FZF_ROOT)/bin/fzf
$(eval $(call git_submodule,fzf,$(FZF_ROOT)))
$(fzf_target): $(fzf_head_file)
	@# Officially:
	@# $DEPS_DIR/fzf/install --all
	@# Manually download executable
	$(FZF_ROOT)/install --no-update-rc --no-bash --no-zsh --no-completion --no-key-bindings
	@touch $(fzf_target)
fzf: $(fzf_target)

.PHONY: fzy
fzy_target = $(FZY_ROOT)/fzy
$(eval $(call git_submodule,fzy,$(FZY_ROOT)))
$(fzy_target): $(fzy_head_file)
	$(call require,$(CC))
	$(MAKE) -C $(FZY_ROOT) clean # TODO: cannot rebuild without clean first
	$(MAKE) -C $(FZY_ROOT)
fzy: $(fzy_target)

.PHONY: telescope-fzf-native
telescope-fzf-native_target = $(TELESCOPE_FZF_NATIVE_ROOT)/build/libfzf.so
$(eval $(call git_submodule,telescope-fzf-native,$(TELESCOPE_FZF_NATIVE_ROOT)))
$(telescope-fzf-native_target): $(telescope-fzf-native_head_file)
	$(call require,$(CC))
	$(MAKE) -C $(TELESCOPE_FZF_NATIVE_ROOT)
	@touch $(telescope-fzf-native_target)
telescope-fzf-native: $(telescope-fzf-native_target)

lsps = actionlint typos mbake luacheck stylua prettier jsonlint json-lsp html-lsp css-lsp bash-language-server shfmt shellcheck hadolint dockerfmt tsc kotlin-lsp kotlin-debug-adapter sqlls emmylua_ls js-debug-adapter tree-sitter-cli copilot-language-server
.PHONY: $(lsps)
$(eval $(call mason_package,luacheck))
$(eval $(call mason_package,actionlint))
$(eval $(call mason_package,typos))
$(eval $(call mason_package,mbake))
$(eval $(call mason_package,stylua))
$(eval $(call mason_package,prettier))
$(eval $(call mason_package,jsonlint))
$(eval $(call mason_package,json-lsp))
$(eval $(call mason_package,html-lsp))
$(eval $(call mason_package,css-lsp))
$(eval $(call mason_package,js-debug-adapter))
$(eval $(call mason_package,tsc))
$(eval $(call mason_package,bash-language-server))
$(eval $(call mason_package,shfmt))
$(eval $(call mason_package,shellcheck))
$(eval $(call mason_package,hadolint))
$(eval $(call mason_package,dockerfmt))
$(eval $(call mason_package,kotlin-lsp))
$(eval $(call mason_package,kotlin-debug-adapter))
$(eval $(call mason_package,sqlls))
$(eval $(call mason_package,emmylua_ls))
$(eval $(call mason_package,tree-sitter-cli))
$(eval $(call mason_package,copilot-language-server))

.PHONY: helptags
helptags-paths = $(shell find $(NVIM_DATA_DIRECTORY)/site/pack/default/start $(NVIM_DATA_DIRECTORY)/site/pack/default/opt -maxdepth 2 -mindepth 2 -type d -name doc)
helptags-deps = $(addsuffix /*.txt, $(helptags-paths))
helptags_target = $(addsuffix /tags, $(helptags-paths))
$(helptags_target)&: $(helptags-deps) $(telescope-fzf-native)
	$(call require,nvim)
	$(NVIM) --headless \
			-c "set runtimepath+=$(NVIM_DATA_DIRECTORY)/site/pack/default/opt/*" \
			-c "helptags ALL" -c q
helptags: $(helptags_target)

.PHONY: treesitter
# print in neovim prints to stderr
treesitter-langs = bash c cpp css graphql haskell html javascript json latex lua regex scala java svelte typescript yaml kotlin vim vimdoc sql markdown markdown_inline
treesitter-langs-params = $(subst $(SPACE),$(COMMA),$(foreach lang,$(treesitter-langs),'$(lang)'))
treesitter_target = $(addprefix $(TREESITTER_PARSERS)/, $(addsuffix .so, $(treesitter-langs)))
# errors in -c don't affect nvim's exit code, so cquit explicitly when a parser fails
treesitter_run = lua local ok, res = pcall(function() return require('nvim-treesitter').$1({ $(treesitter-langs-params) }):wait(30000000) end) if not (ok and res) then vim.cmd.cquit() end
# installing treesitter requires that all neovim config has been installed into rtp (home task)
# also, some parsers depend on the tree-sitter-cli (latex), so make sure it is installed too
$(treesitter_target) &: $(TREESITTER_ROOT)/lua/nvim-treesitter/parsers.lua $(telescope-fzf-native) $(tree-sitter-cli_target)
	$(call require,nvim)
	@# https://github.com/nvim-treesitter/nvim-treesitter/issues/2533
	@# rm -f $(treesitter-targets)
	@# mason is loaded on UIEnter, which never fires headless; force it so tree-sitter is on PATH
	$(NVIM) --headless \
			 -c "lua require('yall').ensure('mason')" \
			 -c "$(call treesitter_run,install)" \
			 -c "$(call treesitter_run,update)" \
			 -c q
	@touch $(treesitter_target)
treesitter: $(treesitter_target)

.PHONY: eslint_d
eslint_d_target = $(ESLINT_D_ROOT)/node_modules
$(eval $(call git_submodule,eslint_d,$(ESLINT_D_ROOT)))
$(eslint_d_target): $(eslint_d_head_file)
	npm --prefix $(ESLINT_D_ROOT) ci --omit=dev --ignore-scripts
eslint_d: $(eslint_d_target)

# switch to a mason_package if pi-acp is ever added to mason-registry
.PHONY: pi-acp
pi-acp_target = $(PI_ACP_ROOT)/dist/index.js
$(eval $(call git_submodule,pi-acp,$(PI_ACP_ROOT)))
$(pi-acp_target): $(pi-acp_head_file)
	npm --prefix $(PI_ACP_ROOT) ci --ignore-scripts
	npm --prefix $(PI_ACP_ROOT) run build
	npm --prefix $(PI_ACP_ROOT) prune --omit=dev --ignore-scripts
	chmod +x $@
pi-acp: $(pi-acp_target)

.PHONY: difftastic_nvim
difftastic_nvim_target = $(NVIM_DIFFTASTIC_ROOT)/target/release/libdifftastic_nvim.so
$(eval $(call git_submodule,difftastic_nvim,$(NVIM_DIFFTASTIC_ROOT)))
$(difftastic_nvim_target): $(difftastic_nvim_head_file)
	$(call require,cargo)
	cd $(NVIM_DIFFTASTIC_ROOT) && cargo build --release
	@touch $(difftastic_nvim_target)
difftastic_nvim: $(difftastic_nvim_target)

.PHONY: vim_jsdoc
vim_jsdoc_target = $(VIM_JSDOC_ROOT)/lib/lehre
$(eval $(call git_submodule,vim_jsdoc,$(VIM_JSDOC_ROOT)))
$(vim_jsdoc_target): $(vim_jsdoc_head_file)
	$(call require,npm)
	$(MAKE) -C$(VIM_JSDOC_ROOT) clean && $(MAKE) -C$(VIM_JSDOC_ROOT) install
	@touch $(vim_jsdoc_target)
	git -C $(VIM_JSDOC_ROOT) restore lib/yarn.lock
vim_jsdoc: $(vim_jsdoc_target)

logrotate_target = $(LOGROTATE_DIR)/xsession.conf
$(logrotate_target): $(LOGROTATE_DIR)/xsession.conf.in
	sed 's|@XDG_STATE_HOME@|$(XDG_STATE_HOME)|g' $< > $@
logrotate: $(logrotate_target)

# Claude Code has no user-scope settings.local.json to keep per-machine settings (e.g. autoMode) out of git:
# ~/.claude/settings.local.json only applies to sessions started in ~ itself, and autoMode is only read from
# ~/.claude/settings.json, managed settings or --settings. Until that exists (the CLAUDE.md equivalent,
# https://github.com/anthropics/claude-code/issues/15396, was closed as not planned), merge an untracked file
# into the generated settings.json. It lives outside ~/.claude so it is not picked up as local settings for
# sessions in ~, and under ~/.config/dotfiles since Claude Code itself never reads it.
# Claude Code has no XDG support (https://github.com/anthropics/claude-code/issues/1455): CLAUDE_CONFIG_DIR is the
# only way to relocate ~/.claude, and it moves config, state and credentials together. ~/.config/claude is avoided
# because some versions have used $XDG_CONFIG_HOME/claude as the config dir
# (https://github.com/anthropics/claude-code/issues/2350), so a file there could be loaded or clobbered.
# jq's `*` deep-merges objects but replaces arrays.
claude_settings_target = $(CLAUDE_DIR)/settings.json
$(claude_settings_target): $(CLAUDE_DIR)/settings.json.in $(wildcard $(CLAUDE_LOCAL_SETTINGS))
	$(call require,jq)
	sed 's|@HOME@|$(HOME)|g' $< | jq -s 'reduce .[] as $$s ({}; . * $$s)' - $(wildcard $(CLAUDE_LOCAL_SETTINGS)) > $@
claude_settings: $(claude_settings_target)

# npmrc has no import directive (https://github.com/npm/rfcs/issues/641) and npm only reads ~/.npmrc as user config
# (no XDG location, https://github.com/npm/rfcs/issues/586), so concatenate the tracked settings with an untracked
# file holding auth tokens. npm expands ${VAR} in values itself, so the template needs no substitution.
npmrc_target = $(NPMRC)
$(npmrc_target): $(NPMRC).in $(wildcard $(NPMRC_LOCAL))
	cat $^ > $@
	chmod 600 $@
npmrc: $(npmrc_target)

# typos and ripgrep read .ignore, and a walk would otherwise read every submodule's upstream sources
typos_ignore_target = .ignore
$(typos_ignore_target): .gitmodules
	git config --file .gitmodules --get-regexp '\.path$$' | cut -d' ' -f2 > $@
typos_ignore: $(typos_ignore_target)

.PHONY: caldir
caldir_version = $(call get_version,caldir)
caldir_arch = $(shell case $$(uname -m) in \
	x86_64$(CP) echo x86_64 ;; \
	aarch64|arm64$(CP) echo aarch64 ;; \
	*$(CP) echo unknown ;; \
	esac)
# upstream has no version in the asset name, so add one to fetch it again on bumps
caldir_archive = caldir-$(caldir_version)-$(caldir_arch)-unknown-linux-musl.tar.gz
$(VENDOR)/$(caldir_archive):
	$(call require,wget)
	wget https://github.com/t4t5/caldir/releases/download/v$(caldir_version)/caldir-$(caldir_arch)-unknown-linux-musl.tar.gz -O $@
caldir_target = $(VENDOR)/caldir/caldir $(VENDOR)/caldir/caldir-provider-google
$(caldir_target) &: $(VENDOR)/$(caldir_archive)
	mkdir -p $(VENDOR)/caldir
	tar xzf $< -C $(VENDOR)/caldir
caldir: $(caldir_target)

# --keep-going: -k ensures independent branches continue even if one fails.
# MAKEFLAGS += -k
TARGETS = \
	mpv-mpris \
	xwinwrap \
	acpilight \
	ccls \
	fzf \
	fzy \
	telescope-fzf-native \
	vim_jsdoc \
	eslint_d \
	pi-acp \
	helptags \
	nerd_fonts \
	iosevka \
	carapace \
	emmylua_check \
	yubikey-touch-detector \
	pi \
	rtk \
	skills \
	i3status \
	treesitter \
	atuin \
	sesh \
	coursier \
	metals \
	difftastic_nvim \
	avante \
	logrotate \
	claude_settings \
	npmrc \
	typos_ignore \
	$(lsps)

.PHONY: build
$(TARGETS): | $(submodules_target) # order-only dependency
build: $(TARGETS)
