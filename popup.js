import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

import {FEDORA, FLATPAK} from './backend.js';
import {badgeText, isKernel, plural} from './text.js';
import {Hero} from './popup/hero.js';
import {Section} from './popup/section.js';
import {buildSettings} from './popup/settings.js';
import {askReboot, flatpakRow, icon, label, resize, reveal, rpmRow, swap, vbox} from './popup/ui.js';

export {ICON, askReboot} from './popup/ui.js';

export class UpdatesPopup {
    constructor(ext) {
        this._ext = ext;
        this._dialog = new ModalDialog.ModalDialog({styleClass: 'maj-dialog', destroyOnClose: false});
        const content = this._dialog.contentLayout;
        content.clip_to_allocation = true;
        this._hero = new Hero(this._dialog, () => this._ext.check(), () => this._toggleSettings());
        this._gear = this._hero.gear;
        content.add_child(this._hero.actor);
        content.add_child(this._buildReboot());

        const only = open => Object.values(this._sections).forEach(s => s !== open && s.fold());
        this._sections = {
            kernel: new Section('Noyau Linux', 'computer-symbolic', rpmRow, only, content, () => ext.install('kernel')),
            [FEDORA]: new Section('Système Fedora', 'system-software-install-symbolic', rpmRow, only, content, () => ext.install(FEDORA)),
            [FLATPAK]: new Section('Applications Flatpak', 'application-x-addon-symbolic', flatpakRow, only, content, () => ext.install(FLATPAK)),
        };
        this._scroll = vbox('maj-lists');
        Object.values(this._sections).forEach(s => this._scroll.add_child(s.actor));
        content.add_child(this._scroll);
        this._settingsBox = null;
    }

    _buildReboot() {
        this._reboot = new St.BoxLayout({style_class: 'maj-reboot'});
        this._reboot.add_child(icon('system-reboot-symbolic', 'maj-row-icon'));
        this._rebootText = label('', 'maj-reboot-text', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._rebootText.clutter_text.line_wrap = true;
        this._reboot.add_child(this._rebootText);
        const button = new St.Button({label: 'Redémarrer', style_class: 'maj-pill', can_focus: true, y_align: Clutter.ActorAlign.CENTER});
        button.connect('clicked', () => {
            this.close();
            askReboot();
        });
        this._reboot.add_child(button);
        return this._reboot;
    }

    _toggleSettings() {
        const on = this._gear.checked;
        const content = this._dialog.contentLayout;
        if (on && !this._settingsBox) {
            this._settingsBox = buildSettings(this._ext.settings, content, () => this.isOpen);
            this._settingsBox.hide();
            content.add_child(this._settingsBox);
        }
        if (on)
            swap(this._scroll, this._settingsBox, content);
        else if (this._settingsBox)
            swap(this._settingsBox, this._scroll, content);
        this._hero.gearLook(on, true);
    }

    _buttons(primary) {
        const key = primary ?? '';
        if (key === this._primaryKey)
            return;
        this._primaryKey = key;
        const buttons = [{label: 'Fermer', action: () => this.close(), key: Clutter.KEY_Escape}];
        if (primary) {
            buttons.push({label: primary, default: true, action: () => {
                if (this._ext.count)
                    this._ext.install();
                else
                    this._ext.check();
            }});
        }
        this._dialog.setButtons(buttons);
    }

    open() {
        this._gear.checked = false;
        this._hero.gearLook(false, false);
        this._settingsBox?.hide();
        this._scroll.show();
        this._dialog.setInitialKeyFocus(this._dialog.buttonLayout.get_first_child());
        this._dialog.open();
        [this._hero.actor, this._reboot, this._scroll].forEach((actor, i) => reveal(actor, 80 + i * 70));
        Object.values(this._sections).forEach(s => s.expand(false, false));
    }

    close() {
        this._dialog.close();
    }

    get isOpen() {
        const {OPENED, OPENING} = ModalDialog.State;
        return [OPENED, OPENING].includes(this._dialog.state);
    }

    get actor() {
        return this._dialog;
    }

    _split(fedora) {
        if (this._splitFrom !== fedora) {
            this._splitFrom = fedora;
            this._splitParts = {
                kernel: fedora.filter(p => isKernel(p.name)),
                system: fedora.filter(p => !isKernel(p.name)),
            };
        }
        return this._splitParts;
    }

    sync() {
        const ext = this._ext;
        const {fedora, flatpak, errors, checking, checkedAt, install, failure, reboot} = ext.state;
        const count = ext.count;
        const errorCount = Object.keys(errors).length;
        const checked = checkedAt ? `Vérifié à ${checkedAt.format('%H:%M')}` : 'Première vérification dans quelques minutes';
        let primary = null;

        this._hero.busy(checking, install);

        if (install) {
            this._hero.show({tone: 'accent',
                title: install.steps > 1 ? `Installation ${install.step + 1} sur ${install.steps}` : 'Installation des mises à jour…',
                subtitle: install.label});
        } else if (checking) {
            this._hero.show({tone: 'neutral', title: 'Recherche des mises à jour…',
                subtitle: 'Dépôts Fedora et Flathub'});
        } else if (failure) {
            this._hero.show({tone: 'error', title: 'Échec de la mise à jour', subtitle: failure});
            primary = count ? 'Réessayer' : null;
        } else if (count) {
            const chips = [];
            const {kernel, system} = this._split(fedora);
            if (kernel.length)
                chips.push([`Noyau ${badgeText(kernel.length)}`, true]);
            if (system.length)
                chips.push([`Fedora ${badgeText(system.length)}`, false]);
            if (flatpak.length)
                chips.push([`Flatpak ${badgeText(flatpak.length)}`, false]);
            this._hero.show({tone: 'accent', title: plural(count, 'mise à jour disponible', 'mises à jour disponibles'),
                subtitle: checked, chips});
            primary = 'Tout mettre à jour';
        } else if (errorCount) {
            this._hero.show({tone: 'error', title: 'Vérification incomplète',
                subtitle: `${checked}. Détail ci-dessous.`});
            primary = 'Réessayer';
        } else {
            this._hero.show({tone: 'success', title: 'Votre système est à jour', subtitle: checked});
        }
        this._buttons(primary);

        this._reboot.visible = reboot.required && !install;
        this._rebootText.text = reboot.packages.some(p => isKernel(p))
            ? 'Redémarrez pour utiliser le nouveau noyau'
            : 'Redémarrez pour terminer la mise à jour';

        const {kernel, system} = this._split(fedora);
        const busy = checking || Boolean(install);
        const lists = [['kernel', kernel, null], [FEDORA, system, errors[FEDORA] ?? null], [FLATPAK, flatpak, errors[FLATPAK] ?? null]];
        const appearing = lists.filter(([key, items, error]) => !this._sections[key].actor.visible && (items.length > 0 || error));
        const leaving = lists.some(([key, items, error]) => this._sections[key].actor.visible && !items.length && !error);
        const apply = () => lists.forEach(([key, items, error]) => this._sections[key].sync(items, error, busy));
        if (this.isOpen && (appearing.length || leaving))
            resize(this._dialog.contentLayout, apply);
        else
            apply();
        if (this.isOpen)
            appearing.forEach(([key], i) => reveal(this._sections[key].actor, 80 * i));
    }

    openSoon() {
        if (this._openId)
            return;
        this._openId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._openId = 0;
            this.open();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._openId)
            GLib.Source.remove(this._openId);
        this._openId = 0;
        this._dialog.close();
        this._dialog.destroy();
        this._dialog = null;
    }
}
