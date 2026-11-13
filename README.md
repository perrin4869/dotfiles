# Dotfiles

## Dependencies

Several components included in this repository require local build toolchains to be available on the system. The primary build-time dependencies are:

- `make`
- [`stow`](https://www.gnu.org/software/stow/) — used to install configuration files into the home directory via symbolic links
- `clang` (required for `ccls`)
- `gcc` (required for `mpv-mpris`, `fzy`)
- `rust` (required for `atuin`, `difftastic_nvim`)
- `go` (required for `yubikey-touch-detector`, `sesh`)
- `nodejs` (required for `eslint_d`, `vim-jsdoc` and multiple tools installed via `mason`)
- `luarocks` (required for multiple tools installed via `mason`)
- `yq` (used internally by `mason`)

In addition, the following third-party system dependencies are assumed to be present and are configured by default as either desktop applications or TUI applications:

- `xrandr`
- `xrdb`
- `i3`
- `i3status`
- `i3lock`
- `ranger`
- `pass`
- `pass-otp`
- `rofi`
- `rofi-pass`
- `sxhkd`
- `blueman`
- `dunst`
- `xscreensaver`
- `udiskie`
- `gammastep`
- `ibus`
- `fcitx5`
- `fcitx5-mozc`
- `picom`
- `maim`
- `playerctl`
- `noto-emoji`
- `zathura`
- `alacritty`
- `kitty`
- `wezterm`
- `ghostty`
- `urxvt`
- `ripgrep`
- `tmux` (3.3+)
- `bat`
- `fd`
- `zoxide` (optional, [system/zoxide](https://slackbuilds.org/repository/15.0/system/zoxide/))
- `spot`
- `zen`
- `difftastic`
- `gh` (used for git credential authentication over HTTPS)
- `socat` (used by pi's `gh` wrapper to ask the session before a post)
- `joystickwake` (optionally requires `python-dbus-fast` and `python-xlib` when running under X11)
- `helvum`
- `logrotate`
- `cron`

### Slackware-specific

On Slackware systems, the following additional dependency is optional:

- `sun`

## Installation

To build all required components and install the configuration files into the home directory, run the following commands:

```sh
make
make install
```

## Development

`make prepare` installs [`pre-commit`](https://pre-commit.com/) and wires the git hook once per clone:

```sh
make prepare
```

It runs `luacheck` and `stylua --check` on staged Lua files, the same checks as the `lint` job in CI. It also checks each commit message against [Conventional Commits](https://www.conventionalcommits.org), as the `commits` job does for a PR's commits and title.

## Zen Browser Configuration

The following preferences are used by the Zen browser and are expected to be defined in:

```
~/.zen/{profile_dir}/prefs.js
```

```js
user_pref("browser.tabs.insertAfterCurrent", true);
user_pref("zen.theme.content-element-separation", 0);
user_pref("zen.view.experimental-force-window-controls-left", true);
```

### uBlock Origin Filters

Custom uBlock Origin filters ("My filters") are declared in [`home/.mozilla/native-messaging-hosts/uBlock0@raymondhill.net.json`](home/.mozilla/native-messaging-hosts/uBlock0@raymondhill.net.json), which `stow` links to `~/.mozilla/native-messaging-hosts/uBlock0@raymondhill.net.json`. This is Firefox's [managed storage](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/managed) native-manifest mechanism (requires uBlock Origin 1.33.0+): on startup, uBlock reads this file and applies `data.toOverwrite.filters` to its own "My filters" pane, so no manual dashboard/import step is required in either browser profile. Because `Vendor=Mozilla` in Zen's `application.ini`, Zen shares the same `~/.mozilla/native-messaging-hosts` directory as regular Firefox, so this applies to any Mozilla-vendor profile with uBlock Origin installed.

Notes:
- A full browser restart is required to pick up changes to this file.
- `toOverwrite` fully replaces the "My filters" pane content on every launch, so any filters added manually through the uBlock UI will be reverted on restart — treat this file as the source of truth and edit it instead.

### Backlight control (acpilight)

[`acpilight`](https://gitlab.com/wavexx/acpilight) provides a backward-compatible `xbacklight` replacement that controls brightness via `/sys/class/backlight` instead of X11's RandR `Backlight` property, so it works for laptop panels the RandR property was never wired up for, and it's driven by a gammastep hook ([`home/.config/gammastep/hooks/backlight`](home/.config/gammastep/hooks/backlight)) that dims the display along with the day/night cycle.

Controlling an external/desktop monitor's brightness this way additionally requires the **`ddcci-driver-linux`** kernel module, which exposes DDC/CI-controlled monitors under `/sys/class/backlight/ddcci*` (the same interface as a native panel), so the same hook script works unmodified on both a laptop (native panel) and a desktop (DDC/CI monitor):

- **Arch Linux**: AUR package `ddcci-driver-linux-dkms` (or `-git` for newer kernels)
- **Slackware**: [`ddcci-driver-linux`](https://slackbuilds.org/repository/15.0/system/ddcci-driver-linux/) on SlackBuilds.org

System settings required:

- **Registering each monitor's DDC/CI device**, since `ddcci-driver-linux` doesn't autodetect monitors on its own -- it needs the main device (address `0x37`) added manually per i2c bus. Add the following snippet to your system's startup (adjust the `card0-*` glob to match which GPU your monitors are on):
  ```sh
  /sbin/modprobe ddcci-backlight

  # DisplayPort connectors expose the real DDC/CI-capable channel as a direct
  # i2c-N subdirectory of the connector itself (the AUX-channel-backed
  # adapter); their `ddc` symlink instead points to a separate, more limited
  # legacy adapter that can't complete the full DDC/CI handshake. HDMI
  # connectors have no such split -- their `ddc` symlink is the only (and
  # correct) adapter.
  (
    for conn in /sys/class/drm/card0-*/; do
      [ "$(cat "$conn/status" 2>/dev/null)" = "connected" ] || continue
      direct=$(ls -d "$conn"i2c-* 2>/dev/null | head -1)
      if [ -n "$direct" ]; then
        # DP
        ddc_bus=$(basename "$direct")
      else
        # HDMI
        ddc_link="$conn/ddc"
        [ -e "$ddc_link" ] || continue
        ddc_bus=$(basename "$(readlink -f "$ddc_link")")
      fi
      bus_num=${ddc_bus#i2c-}
      [ -e "/sys/bus/ddcci/devices/ddcci$bus_num" ] && continue
      echo ddcci 0x37 > "/sys/bus/i2c/devices/$ddc_bus/new_device" 2>/dev/null
    done
  ) & # writing to new_device is a synchronous sysfs call that blocks until the driver's real I2C handshake with that monitor finishes, and it's slow
  ```
- **Installing acpilight's udev rule** so `xbacklight` can write to `/sys/class/backlight` without root:
  ```sh
  sudo install -vCDt /etc/udev/rules.d vendor/acpilight/90-backlight.rules
  sudo udevadm trigger -s backlight -c add
  ```
  (also requires your user to be in the `video` group)

## Calendar

Google Calendar is mirrored to `~/.local/share/calendars/` with [`vdirsyncer`](https://vdirsyncer.pimutils.org/) and read with [`khal`](https://khal.readthedocs.io/). `calendar-sync` runs from cron every five minutes; `calendar-notify` runs from `.xprofile` and shows a dunst notification ten minutes before each event, once per occurrence.

### Setup

1. Install the tools, stow the configuration and (re)install the crontab:
   ```sh
   make calendar
   make install
   ```
2. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **CalDAV API** (not the Calendar API, which is a different product).
3. Configure the OAuth consent screen as **External**, add your account as a test user, then publish the app (**In production**). Personal use does not need verification, but an app left in **Testing** gets refresh tokens that expire after seven days.
4. Create an OAuth client ID of type **Desktop app** and put both values in one `pass` entry, so unlocking them needs a single YubiKey touch (run `pass init <gpg-id>` first if the store does not exist yet):
   ```sh
   pass insert -m google/calendar-oauth-client
   ```
   Paste the two lines, then press Ctrl-D:
   ```
   client_id=...
   client_secret=...
   ```
5. Pick the calendars Google should expose at <https://calendar.google.com/calendar/syncselect>.
6. Authorize once and take the first sync. Expect the unverified-app warning; it is the normal flow for a personal client.
   ```sh
   vdirsyncer discover google_calendar
   vdirsyncer sync
   ```

The configuration holds no secrets. On first use `calendar-secret` shows a dunst notification, plays a sound, and runs `pass show google/calendar-oauth-client` once; it then caches both values in `~/.local/share/vdirsyncer/client-id` and `client-secret` (mode 0600). Later syncs and later logins read that cache, so the YubiKey is needed once, not once per sync or per session, unless the cache is deleted. `.xprofile` fills the cache at login while the notification daemon is up, and leaves the session bus address in `~/.local/state/xsession/dbus-address` for a sync that has to prompt.

The OAuth token in `~/.local/share/vdirsyncer/google-token` is also a 0600 file. At-rest protection is whatever the disk offers, so this assumes full-disk encryption. To avoid the YubiKey entirely, write the two cache files with the values from the Google console instead of using `pass`.

Google is the source of truth: local edits lose conflicts (`conflict_resolution = "b wins"`), and Google rejects `VTODO` items over CalDAV, so keep tasks elsewhere.

`calendar-notify` records the occurrences it has announced in `~/.local/state/calendar-notify/notified`, so an event is not announced twice if the loop or the session restarts. Running `calendar-notify` by hand shows what would be notified right now.
