# Fedora Updates

A GNOME Shell extension that checks for Fedora (`dnf5`) and Flatpak updates and installs them from a desktop popup, with no separate app.

![Quick settings button and top bar count, update list, settings](docs/screenshot.png)

- A round button in the top-right menu, next to Settings, always there. An icon with the count shows in the top bar only while updates are waiting. Clicking either one opens the popup.
- The popup shows the number of updates, the list of Fedora packages and Flatpak apps with their old and new versions, and points out a new kernel.
- "Update all" installs the Fedora packages (the password is asked by the usual GNOME dialog), then the system and user Flatpaks, with a progress bar.
- When a restart is needed, the popup says so and offers to restart.
- Settings live in the popup (gear button): sources to check, notification, count shown, check frequency, automatic updates at chosen hours (admin updates only when that box is ticked; the password dialog then says so).

The extension stays active on the lock screen so a running install can finish; the icon is hidden there. Uninstalling the extension removes the icon, the button and the popup.

The interface is in English, with a French translation used on French desktops.

## Install

From extensions.gnome.org: [Fedora Updates](https://extensions.gnome.org/extension/12224/mises-a-jour/). The page stays private until the first version passes review.

From this repository:

```sh
git clone https://github.com/LetermeFlorent/fedora-updates.git \
  ~/.local/share/gnome-shell/extensions/mises-a-jour@letermeflorent.github.io
gnome-extensions enable mises-a-jour@letermeflorent.github.io
```

On Wayland, GNOME only loads a new extension after logging out.

## Translations

After changing a user-facing string, regenerate the template, update the French file, then compile it:

```sh
xgettext --from-code=UTF-8 --language=JavaScript --keyword=_ --keyword=ngettext:1,2 \
  --package-name=mises-a-jour -f po/POTFILES -o po/mises-a-jour.pot
msgmerge -U po/fr.po po/mises-a-jour.pot
msgfmt --check -o locale/fr/LC_MESSAGES/mises-a-jour.mo po/fr.po
```

## Tests

```sh
gjs -m tests/text.test.js
gjs -m tests/stream.test.js
```

Works with GNOME Shell 51 on Fedora with `dnf5`. License GPL-2.0-or-later.
