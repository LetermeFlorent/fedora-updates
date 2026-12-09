import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {FEDORA, FLATPAK} from './backend.js';
import {badgeText, isKernel} from './text.js';
import {Hero} from './popup/hero.js';
import {Section} from './popup/section.js';
import {buildSettings} from './popup/settings.js';
import {askReboot, flatpakRow, icon, label, resize, reveal, rpmRow, swap, vbox} from './popup/ui.js';

const {gettext: _, ngettext} = Extension.defineTranslationFunctions(import.meta.url);

export {ICON, askReboot} from './popup/ui.js';

export class UpdatesPopup {
    constructor(ext) {
        this._ext = ext;
        this._dialog = new ModalDialog.ModalDialog({styleClass: 'maj-dialog prompt-dialog', destroyOnClose: false});
        const content = this._dialog.contentLayout;
        content.clip_to_allocation = true;
        this._hero = new Hero(this._dialog, () => this._ext.check(), () => this._toggleSettings());
        this._gear = this._hero.gear;
        content.add_child(this._hero.actor);
        content.add_child(this._buildReboot());

        const only = open => Object.values(this._sections).forEach(s => s !== open && s.fold());
        this._sections = {
            kernel: new Section(_('Linux kernel'), 'computer-symbolic', rpmRow, only, content, () => ext.install('kernel')),
            [FEDORA]: new Section(_('Fedora system'), 'system-software-install-symbolic', rpmRow, only, content, () => ext.install(FEDORA)),
            [FLATPAK]: new Section(_('Flatpak apps'), 'application-x-addon-symbolic', flatpakRow, only, content, () => ext.install(FLATPAK)),
        };
        this._scroll = vbox('maj-lists');
        Object.values(this._sections).forEach(s => this._scroll.add_child(s.actor));
        content.add_child(this._scroll);
        this._settingsBox = null;
    }

    _buildReboot() {
        this._reboot = new St.BoxLayout({style_class: 'maj-reboot prompt-dialog-error-label'});
        this._reboot.add_child(icon('system-reboot-symbolic', 'maj-row-icon'));
        this._rebootText = label('', 'maj-reboot-text', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._rebootText.clutter_text.line_wrap = true;
        this._reboot.add_child(this._rebootText);
        const button = new St.Button({label: _('Restart'), style_class: 'button maj-pill', can_focus: true, y_align: Clutter.ActorAlign.CENTER});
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
        const buttons = [{label: _('Close'), action: () => this.close(), key: Clutter.KEY_Escape}];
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
        reveal(this._hero.actor, 80);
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
        const checked = checkedAt ? _('Checked at %s').format(checkedAt.format('%H:%M')) : _('First check in a few minutes');
        let primary = null;

        this._hero.busy(checking, install);

        if (install) {
            this._hero.show({tone: 'accent',
                title: install.steps > 1 ? _('Installing %d of %d').format(install.step + 1, install.steps) : _('Installing updates…'),
                subtitle: install.label});
        } else if (checking) {
            this._hero.show({tone: 'neutral', title: _('Checking for updates…'),
                subtitle: _('Fedora and Flathub repositories')});
        } else if (failure) {
            this._hero.show({tone: 'error', title: _('Update failed'), subtitle: failure});
            primary = count ? _('Try again') : null;
        } else if (count) {
            const chips = [];
            const {kernel, system} = this._split(fedora);
            if (kernel.length)
                chips.push([_('Kernel %s').format(badgeText(kernel.length)), true]);
            if (system.length)
                chips.push([`Fedora ${badgeText(system.length)}`, false]);
            if (flatpak.length)
                chips.push([`Flatpak ${badgeText(flatpak.length)}`, false]);
            this._hero.show({tone: 'accent', title: ngettext('%d update available', '%d updates available', count).format(count),
                subtitle: checked, chips});
            primary = _('Update all');
        } else if (errorCount) {
            this._hero.show({tone: 'error', title: _('Check incomplete'),
                subtitle: _('%s. Details below.').format(checked)});
            primary = _('Try again');
        } else {
            this._hero.show({tone: 'success', title: _('Your system is up to date'), subtitle: checked});
        }
        this._buttons(primary);

        this._reboot.visible = reboot.required && !install;
        this._rebootText.text = reboot.packages.some(p => isKernel(p))
            ? _('Restart to use the new kernel')
            : _('Restart to finish the update');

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
        this._keepFocus();
    }

    _keepFocus() {
        if (!this.isOpen)
            return;
        const focus = global.stage.get_key_focus();
        if (focus && focus !== global.stage && this._dialog.contains(focus))
            return;
        this._dialog.buttonLayout.get_first_child()?.grab_key_focus();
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
