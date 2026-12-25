@~/.agents/AGENTS.md

# Memory

Memory is one store, shared by every project, personal and work alike, so keep it small and durable. It lives in `~/.pi/agent/pi-hermes-memory`: `MEMORY.md` for notes (5000 characters), `USER.md` for my profile (5000) and `STANDING.md` for rules I pin. The prompt carries the policy rather than the memories, so search before assuming.

Save:
- Preferences and corrections about how to work with me that apply across projects.
- Non-obvious facts about my environment and tooling (dotfiles layout, Slackware, how tools are installed and pinned).
- Decisions with their reasons, when they will matter in later sessions.

Do not save:
- Secrets, tokens, credentials, keys, or anything read from credential or `.env` files.
- Work-specific details: client, employer or customer names, internal URLs, proprietary code or data.
- Anything the repository already records (code structure, git history, AGENTS.md/CLAUDE.md contents).
- Task progress or details that only matter to the current session.

Look up with `memory_search` or `session_search`; write with `memory_add`, revise with `memory_replace`, delete with `memory_remove`. Before saving, search for an existing entry and replace it instead of adding a duplicate. Something to do later belongs in `todo`, not in memory.

# Scratchpad

Things to fix later live in a file of my own, outside the repository, and injected while it exists. Add and tick items there with the edit tool rather than holding them in a conversation.

@~/.pi/agent/includes/scratchpad.md

# Scratch files

`/tmp` is persisted here, on the root filesystem, so an extracted package tree outlives the session that made it. Extract into `/dev/shm` instead, which `sandbox.json` binds into the sandbox: `mktemp -d /dev/shm/pi.XXXXXX` gives a 0700 directory that disappears at reboot and never needs deleting.

Anything else that looks like tmpfs is private to one command: without a write allowance, `/dev/shm` and `/run/user/...` are rebuilt for every `bash` call, so a file written in one is gone in the next. That makes `/tmp` the only place a multi-command scratch survives, which is why it has to be cleaned up by hand.

# sudo

- `sudo` cannot run while the sandbox is on: commands run with `no new privileges`, so sudo never gets root. If a task needs it, ask me to turn the sandbox off (`/sandbox-disable`), run the command, and ask me to turn it back on (`/sandbox-enable`).

# Clipboard

The clipboard rules in `~/.agents/AGENTS.md` need one adjustment while the sandbox is on, and it is toggled per session (`/sandbox-disable`, `/sandbox-enable`):

- Sandboxed, each command runs in its own PID namespace (`bwrap --unshare-pid --die-with-parent`), so the clipboard tool's forked child dies with the command and the paste is empty. Keep xclip in the foreground until `clipboard-keep` takes the selection: `timeout 3 xclip -quiet -selection clipboard -in <file> >/dev/null 2>&1`. It exits as soon as the daemon owns the text; exit 124 means the daemon is not running and the copy is lost.
- Unsandboxed there is no namespace to tear down, so a plain invocation is enough; the forked child outlives the command and keeps serving the selection.
- If a check is genuinely needed, do it from a later command (`xclip -selection clipboard -out`, `wl-paste`, `pbpaste`): a read in the same command always passes, because the owner is alive at that instant.
