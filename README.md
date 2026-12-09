# Mises à jour

Une extension GNOME Shell qui cherche les mises à jour Fedora (`dnf5`) et Flatpak, et les installe sans ouvrir de fenêtre : tout se passe dans le menu des réglages rapides, en haut à droite.

- Une petite icône apparaît dans la barre quand des mises à jour attendent, avec leur nombre. Un clic dessus ouvre directement le menu des mises à jour.
- Le menu montre le nombre de mises à jour, la liste des paquets Fedora et des applications Flatpak avec l'ancienne et la nouvelle version, et signale un nouveau noyau.
- « Tout mettre à jour » installe les paquets Fedora (le mot de passe est demandé par la fenêtre habituelle de GNOME), puis les Flatpak système et utilisateur, avec une barre de progression.
- Quand un redémarrage est nécessaire, le menu le dit et propose de redémarrer.
- Les réglages sont dans le même menu : sources à vérifier, notification, nombre affiché, fréquence de vérification.

L'extension reste active sur l'écran de verrouillage pour qu'une installation en cours aille à son terme ; l'icône y est masquée. Désinstaller l'extension retire l'icône et le menu.

## Installation

```sh
git clone https://github.com/LetermeFlorent/mises-a-jour.git \
  ~/.local/share/gnome-shell/extensions/mises-a-jour@letermeflorent.github.io
gnome-extensions enable mises-a-jour@letermeflorent.github.io
```

Sous Wayland, GNOME ne charge une nouvelle extension qu'après une déconnexion.

## Tests

```sh
gjs -m tests/text.test.js
```

Compatible GNOME Shell 51 à 55, Fedora avec `dnf5`. Licence GPL-2.0-or-later.
