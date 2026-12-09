# Mises à jour

Une extension GNOME Shell qui cherche les mises à jour Fedora (`dnf5`) et Flatpak, et les installe depuis une fenêtre popup du bureau, sans application à part.

- Un bouton rond dans le menu en haut à droite, à côté de Paramètres, toujours présent. Une icône avec le nombre apparaît dans la barre du haut seulement quand des mises à jour attendent. Un clic sur l'un ou l'autre ouvre la popup.
- La popup montre le nombre de mises à jour, la liste des paquets Fedora et des applications Flatpak avec l'ancienne et la nouvelle version, et signale un nouveau noyau.
- « Tout mettre à jour » installe les paquets Fedora (le mot de passe est demandé par la fenêtre habituelle de GNOME), puis les Flatpak système et utilisateur, avec une barre de progression.
- Quand un redémarrage est nécessaire, la popup le dit et propose de redémarrer.
- Les réglages sont dans la popup (roue dentée) : sources à vérifier, notification, nombre affiché, fréquence de vérification, mise à jour automatique aux heures choisies (les mises à jour administrateur seulement si la case est cochée ; la fenêtre du mot de passe l’indique alors).

L'extension reste active sur l'écran de verrouillage pour qu'une installation en cours aille à son terme ; l'icône y est masquée. Désinstaller l'extension retire l'icône, le bouton et la popup.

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
