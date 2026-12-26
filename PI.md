# PI.md

The pi config lives in `home/.pi/agent` and is stowed to `~/.pi/agent`. This file lists the switches this repo adds or configures, and where to flip each one: a command, an environment variable, or a project's `.pi/settings.json`.

Project settings go in `.pi/settings.json` at the project root. That file is ignored globally, so it stays local to each checkout. Project values take precedence over the global `~/.pi/agent/settings.json`, field by field, and apply only once pi trusts the project. A section with an invalid value is ignored, with a warning, and its defaults apply.

`home/.pi/agent/settings.json` names the generated `extensions/settings.schema.json` in its `$schema`, so an editor that reads that key, jsonls included, completes the sections below and checks their values. A project gets the same by pointing `$schema` at that file in its own `.pi/settings.json`, relative to where that file sits.

---

## Model

pi defaults to local Ollama (`gemma4:12b`). Claude through `pi-claude-bridge` is opt-in, per project or per session. Its config, `home/.pi/agent/claude-bridge.json`, sets `provider.disableAllHooks`, which disables nothing today, since `~/.claude/settings.json` and the three LSP plugins it enables declare no hooks, and keeps a hook added there later from running, and doing its work twice, inside a bridge turn. `provider.userSettings` keeps its default `true`, since that file also carries the `env` a bridge turn runs with, `SUDO_ASKPASS` included. A project's `.claude/settings.json` is never loaded by the bridge either way.

Ollama Cloud comes from `pi-ollama-cloud` as the `ollama-cloud` provider, with its models discovered from the account and the key read from `OLLAMA_API_KEY` (or `/login`). Its web tools are off in `ollama-cloud.json`, since pi-web-access covers search and fetch.

`modelThinkingLevels` raises thinking on the plan model (`ollama-cloud/deepseek-v4-pro:0813`) to `high`; every other model stays at the `medium` default.

Per project, in `.pi/settings.json`:

```json
{
  "defaultProvider": "claude-bridge",
  "defaultModel": "claude-sonnet-5-5"
}
```

Per session: `/model`, or `Alt+P` / `Alt+Shift+P` to cycle.

---

## Keys

`home/.pi/agent/keybindings.json` keeps pi's keymaps and makes one trade: `ctrl+p` and `ctrl+n` browse prompt history and move the selection in an open list (`tui.editor.historyPrevious`/`historyNext`, `tui.select.up`/`down`), so cycling models moves to `Alt+P` and `Alt+Shift+P`, and toggling a provider in the scoped models list to `Alt+P`.

`Ctrl+L` stays pi's model selector, and the tree view's labeled-entries filter with it. The redraw this repo adds for a screen another program has damaged is `Alt+R` (`extensions/redraw.ts`), or `/redraw`, which also works while a dialog is open.

---

## Tools

`codemode` is on by default. It lets the model write a JavaScript script that calls pi's other tools in a QuickJS sandbox, so a script can run calls in parallel and filter large output before the model sees it. The switch is `defaultTools`, the list of tools enabled at startup:

```json
{
  "defaultTools": ["+codemode"]
}
```

`+name` and `-name` change the inherited selection rather than replacing it, so the default `read`, `bash`, `edit` and `write` stay. A project turns codemode off with `"defaultTools": ["-codemode"]`, and `/reload` picks up a tool added this way.

---

## Plan router

Plans on one model and implements on another, like Claude Code's `opusplan`, with any provider. It follows `/plan` (pi-plan-mode), including the fresh implementation session.

It is a model, `plan-router/auto`. Select it with `/model`, or make it a project's default in `.pi/settings.json`:

```json
{
  "defaultProvider": "plan-router",
  "defaultModel": "auto",
  "planRouter": {
    "plan": "claude-bridge/claude-opus-5-5",
    "execute": "claude-bridge/claude-sonnet-5-5"
  }
}
```

* `plan` and `execute` are models as `provider/model`, both required, with no defaults. Until both are set, selecting the router reports an extension error and its requests fail.
* Each field can also be set globally. A project value overrides only that field.
* Selecting it warns about a `plan` or `execute` model pi doesn't know. A request routed to an unknown model fails.
* The footer shows the model each response came from, for example `auto → claude-sonnet-5-5`.

Selecting any other model turns it off, including the plan or execute model it was answering on.

---

## Advisor

`rpiv-advisor` has one global reviewer model, so a project on Ollama would send its conversation to that reviewer too. The `advisor` tool is hidden from the model unless a project enables it:

```json
{
  "advisor": { "enabled": true }
}
```

A global `"enabled": true` applies to projects that don't set it, and a project can set `false` to opt out again.

The reviewer model itself is global: `/advisor` picks it for every project (`~/.config/rpiv-advisor/advisor.json`).

---

## Memory

Memory comes from `pi-hermes-memory`, under `~/.pi/agent/pi-hermes-memory`: `MEMORY.md` (agent notes, capped at 5000 characters), `USER.md` (my profile, 5000) and `STANDING.md` (rules I pin), with SQLite behind them for search and the session index. The prompt carries the policy block, not the memories, so writing one does not re-send the conversation to the provider.

`hermes-memory-config.json` turns off what pi-hermes would otherwise call a model for on its own: the background review every 10 turns, the flush on session shutdown, and correction detection. The flush before compaction stays on, since compaction loses the prompt cache anyway and that flush is what carries open work forward; consolidation also stays, since it only runs when a memory file passes its character cap.

Open items live in `~/.pi/agent/includes/scratchpad.md`, kept out of this repository and pulled into the prompt by the `@` line in `home/.pi/agent/AGENTS.md` (`@d3ara1n/pi-context-include`). A missing file is skipped, so a fresh checkout is fine. `pi-ide` and `pi-agents-local-md` come last in `packages`: each returns a whole prompt, and pi drops any section added after that, this one included (ldelossa/pi-ide#6). `/context-include:status` shows what was included, but not whether a later package dropped it.

What memory may store is in `home/.pi/agent/AGENTS.md`. Memory is shared by every project.

## Compaction

`pi-vcc` takes over `/compact` and automatic compaction, without a model call. It is skipped on `claude-bridge`, where Claude's own summary is better and costs nothing extra (`skipForProviders` in `home/.pi/agent/pi-vcc-config.json`).

* `/pi-vcc` compacts now.
* To hand compaction back to pi, set `"overrideDefaultCompaction": false` in `pi-vcc-config.json`.
* `/tree`'s plain Summarize is written by pi-vcc too, with no model call; set `"summarizeBranches": false` in `pi-vcc-config.json` to let pi's model write it.

---

## Tool output

`pi-rtk-optimizer` rewrites the `bash` tool's commands into their `rtk` equivalents (`rtk git status`, `rtk git log`), with `rtk` itself from `make rtk`, which downloads it into `vendor/rtk` for `~/.local/bin/rtk` to link to. On this checkout the rewrite takes `git status` from 883 to 393 characters and `git log -20` from 10,398 to 4,869.

The package's own output compaction is off, in `home/.pi/agent/extensions/pi-rtk-optimizer/config.json`. Left on, it reads the long `git status` format as one conflict with no file names, reduces a failing `npm test` to its counts without the test name or the actual and expected values, and cuts output at 12,000 characters mid-hunk.

`extensions/git-plain-diff.ts` unsets `GIT_EXTERNAL_DIFF` when pi starts, so the `git` it runs prints unified diffs. The shells and `.xprofile` set that variable to `difft`, whose side-by-side output `rtk git diff` cannot parse: it prints the stat and drops every hunk. It is a variable and not `diff.external` in git's config because git has no way to unset that one: an empty value fails with `cannot run`.

`ls`, `grep`, `rg` and `find` stay unrewritten (`exclude_commands` in `home/.config/rtk/config.toml`): rtk drops owners and dates from `ls`, and cuts long match and file lists. `suppress_hook_warning` keeps rtk's "no hook installed" line, which is about its own shell hooks, out of command output. Both settings apply only because `sandbox.json` lets the sandbox read `~/.config/rtk`; without it rtk falls back to its defaults.

* `/rtk` opens the extension's settings, from rewrite mode to the compaction switches above. `showRewriteNotifications` is off, so rewrites happen without a notice per command.
* `rtk gain` shows rtk's savings history; it reads the database the extension points `RTK_DB_PATH` at, since rtk's default path is read-only under the sandbox.

---

## Sandbox

`pi-sandbox` runs the `bash` tool under bubblewrap. The global rules are in `home/.pi/agent/sandbox.json`.

Of `/tmp`, sandboxed commands, `write` and `edit` can only write to `/tmp/agents-<uid>`. `home/.pi/agent/AGENTS.md` tells the agent to use `session-$PI_SESSION_ID` inside it, which pi sets for `bash`. That keeps scratch files sorted, not isolated: nothing enforces it, and a session can write to another's directory. Nothing deletes them.

The runtime makes `/tmp/agents-<uid>` writable for `bash` by itself. The `/tmp/agents-*/**` entry is for `write` and `edit`, and is why pi warns at startup that `bash` ignores glob patterns.

* `pi --no-sandbox`: disable for the session.
* `/sandbox`: show the configuration and this session's allowances.
* `/sandbox-enable`, `/sandbox-disable`: toggle for the session.
* `/sandbox-allow domain <url>`, `/sandbox-allow read <path>`, `/sandbox-allow write <path>`: prompt to add an allowance.
* `.pi/sandbox.json`: per-project rules, loaded only when pi trusts the project. Ignored globally, but tracked in this repo, which keeps the denies for its untracked files there.

Commands typed with `!` run outside the sandbox (`"sandboxUserShell": false` above). `bg_run` jobs (pi-background) go through the `bash` tool like any other command, so they stay inside it: a job that daemonizes and exits does not survive, since its namespace ends with the command.

Commands in `~/.local/bin` are allowed one by one (`~/.local/bin/*`): the links point into the repo, so the sandbox binds each target at the link's own path. A script that loads files next to its real path, such as `eslint_d`, does not run sandboxed (#7043).

pi's docs and examples are readable at `~/.local/share/pi`, a stowed link to `vendor/pi`. `~/.local/bin/pi` is a launcher that sets `PI_PACKAGE_DIR` to it, since pi otherwise resolves its own link and names the checkout in the prompt.

Allowances saved "for all projects" write through the stowed symlink into `home/.pi/agent/sandbox.json`, so they show up in this repo. Review them before committing.

---

## MCP

`home/.pi/agent/mcp.json` runs one server, the filesystem one, read-only: `npx --no -- @modelcontextprotocol/server-filesystem --read-only ~` from `~/.local/share/mcp`. That directory's `package.json` is an npm workspace of this repo, so the version comes from `package-lock.json` and Dependabot bumps it with the rest of npm.

Its tools are `mcp__filesystem__*` (`search_files` for a ripgrep or glob search, plus the read and list tools), and they reach the model the way other undeclared tools do: through a `codemode` script or `tool_search`, so nothing is declared up front. `tool_search` is on, since it is what declares a server's tools on demand:

```json
{
  "defaultTools": ["+codemode", "+tool_search"]
}
```

`--read-only` leaves the write and move tools out, and it reads anything under `~`, so narrow the path argument if that is more than you want one server to see.

---

## Permissions

`pi-permission-system` asks before bash commands (read-only ones excepted) and before access outside the project, and denies secret paths. The global rules are in `home/.pi/agent/extensions/pi-permission-system/config.json`.

* `/permission-system:settings`: configure logging and turn auto-approve on for the session, which answers every ask without a prompt; `/permission-system:auto-approve on` and `pi --auto-approve` do the same, for one launch in the latter case.
* `/permission-system:rules`: every rule in effect in evaluation order, with this session's approvals; a session rule can be removed or changed there, and a config rule suspended for the session.
* `.pi/extensions/pi-permission-system/config.json`: per-project rules, loaded only when pi trusts the project.
* The review log, at `~/.pi/agent/extensions/pi-permission-system/logs/`, records every decision with what decided it, auto-approve included (`auto_approved`), which is how to see what would have asked with it off; it holds command text, so it stays out of the sandbox and out of git.

A recursive `rm` is allowed on literal paths inside `/tmp/agents-<uid>` and denied elsewhere. The config asks about every `rm` with a dash in it, and the `temp-rm` link in `extensions/temp-rm-link.ts` answers, since a pattern can neither name the uid nor find `-r` among other flags.

`cc-safety-net` runs first and hard-blocks destructive commands; it has no per-project switch.

---

## Claude hooks

`pi-claude-hooks` runs the command hooks a Claude Code project declares in `.claude/settings.json` and `.claude/settings.local.json`, plus those in `~/.claude/settings.json`, on pi's own events, so a teammate's format-on-edit or guard hook works without Claude Code. It is installed and off: `"enabled": false` in `home/.pi/agent/claude-hooks.json`, and a project opts in by adding `.pi/claude-hooks.json`:

```json
{
  "enabled": true
}
```

A project's hooks load only once pi trusts it, and its own `disableAllHooks` still turns them off; `pi -e npm:@jordyvanvorselen/pi-claude-hooks` loads the extension for one run without installing it, but the opt-in file is still what decides whether hooks run.

The extension spawns the commands itself rather than through the `bash` tool, so neither `pi-permission-system` nor `pi-sandbox` sees them: project trust is the whole boundary, and a hook runs with your own shell's full reach. A `PreToolUse` hook's `deny` or `ask` is an extra veto, not a replacement for the rules above. Plugin hooks, skill frontmatter hooks, managed settings, and the `http`, `prompt`, `agent` and `mcp_tool` hook types are skipped with a warning.

---

## Terminal

`terminal.clearOnShrink` clears the rows left behind when rendered content shrinks. `terminal.showTerminalProgress` reports turn progress through OSC 9;4, which Ghostty shows on the tab.

`pi-autoname` names a session from its own conversation and puts that name in the terminal title, with a Braille spinner while a turn runs (`π - ⠋ - Database retries`) and the bare name once it settles. It names from the first request/response pair, reconsiders the name when that task settles, checks the topic again every 10 minutes, and renames on demand with `/autoname`.

* The title is its own; only one extension should own it. `"titleSpinner": false` in the `home/.pi/agent/pi-autoname.json` that pi writes on first use leaves the terminal title to pi.
* Naming runs on the session's model, or on the provider/model in `"model"`; `fallbackModels` is where a pinned model falls back to.

---

## Interaction

`steeringMode` and `followUpMode` are `all`: a message sent during a run, and a follow-up queued behind it, are delivered together rather than one at a time.

---

## Transcript

`pi-tidy` folds a run into one line and frames the extension messages around it. `tidy.thinkingOpen` starts thinking blocks open instead of folded to a `thinking` row, so `"hideThinkingBlock": false` reaches the transcript; a folded turn still hides its process thinking until it is opened.

`foldNotices`, `foldMessages` and `foldPrompts` are off. They fold an extension's info notice, the custom message types listed in `foldMessages`, and a prompt matching a pattern in `foldPrompts` into the run each arrived in. `/tidy settings` changes all of it from the keyboard.

---

## Notices

`notices` turns on the four transcript notices. `cacheMisses` reports a response that re-bills a significant part of the prompt cache, such as after a model switch or an idle gap; `cacheWarming` shows the cost of cache warming requests; `compactionCosts` the cost of compactions and branch summaries; and `reasoningDrops` the reasoning items a provider drops from a request. Together they show where a session's token cost goes. `collapseChangelog` shows one line per package after an update instead of the full changelog.

---

## Neovim

### Avante

Use pi as Avante's ACP provider in a project with `.nvim.lua` (see [AVANTE.md](AVANTE.md)):

```lua
vim.g.avante_provider = 'pi'
```

### pi-ide diff review

pi-ide's diff review of pi's edits is off by default, so edits apply directly. The extension does not autoconnect (`"pi-ide": { "autoconnect": false }` in `settings.json`) until ldelossa/pi-ide#3 is fixed, so no diff reaches Neovim; the plugin and these commands stay for when it returns, and `/ide` can still connect by hand.

* `:PiDiffEnable`: review each edit in a diff before it is applied.
* `:PiDiffDisable`: apply edits without review.
* `:PiDiffToggle`: switch between the two.

The setting lasts until Neovim exits.
