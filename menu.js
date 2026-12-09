import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as BarLevel from 'resource:///org/gnome/shell/ui/barLevel.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {FEDORA, FLATPAK} from './backend.js';
import {badgeText, plural, toggleSubtitle, versionText} from './text.js';

export const ICON = 'software-update-available-symbolic';
const KERNEL = /^kernel(-|$)/;
const MAX_ROWS = 80;
const INTERVALS = [1, 6, 12, 24];
const SWITCHES = [
    ['check-fedora', 'Paquets système Fedora'],
    ['check-flatpak', 'Applications Flatpak'],
    ['notify-updates', 'Notifier les nouvelles mises à jour'],
    ['show-update-count', 'Nombre à côté de l\'icône'],
];

const label = (text, style_class, params = {}) => new St.Label({text, style_class, ...params});

function chip(text, accent = false) {
    return label(text, accent ? 'maj-chip maj-chip-accent' : 'maj-chip', {y_align: Clutter.ActorAlign.CENTER});
}

function staticItem(style_class) {
    return new PopupMenu.PopupBaseMenuItem({activate: false, hover: false, can_focus: false, style_class});
}

function updateRow(iconName, title, subtitle, tag) {
    const row = staticItem('maj-row');
    row.add_child(new St.Icon({icon_name: iconName, style_class: 'maj-row-icon', y_align: Clutter.ActorAlign.CENTER}));
    const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    text.add_child(label(title, 'maj-row-title'));
    text.add_child(label(subtitle, 'maj-row-subtitle'));
    row.add_child(text);
    if (tag)
        row.add_child(chip(tag, tag === 'Noyau'));
    return row;
}

const rpmRow = p => updateRow(
    KERNEL.test(p.name) ? 'computer-symbolic' : 'package-x-generic-symbolic',
    p.name, versionText(p.old, p.version), KERNEL.test(p.name) ? 'Noyau' : null);

const flatpakRow = a => updateRow(
    'application-x-addon-symbolic',
    a.name, `${versionText(a.old, a.version)} · ${a.id}`, a.installation === 'user' ? 'Utilisateur' : null);

class UpdateList {
    constructor(title, iconName, rowFor) {
        this.item = new PopupMenu.PopupSubMenuMenuItem(title, true);
        this.item.icon.icon_name = iconName;
        this.item.menu.actor.add_style_class_name('maj-list');
        this._title = title;
        this._rowFor = rowFor;
        this._items = null;
        this._error = null;
    }

    sync(items, error) {
        this.item.visible = items.length > 0 || Boolean(error);
        if (items === this._items && error === this._error)
            return;
        this._items = items;
        this._error = error;
        this.item.menu.removeAll();
        this.item.label.text = error ? `${this._title} · erreur` : `${this._title} · ${items.length}`;
        if (error) {
            this.item.menu.addMenuItem(updateRow('dialog-warning-symbolic', 'Vérification impossible', error, null));
            return;
        }
        for (const entry of items.slice(0, MAX_ROWS))
            this.item.menu.addMenuItem(this._rowFor(entry));
        if (items.length > MAX_ROWS)
            this.item.menu.addMenuItem(updateRow('view-more-symbolic', `Et ${plural(items.length - MAX_ROWS, 'autre', 'autres')}`, '', null));
    }
}

const UpdatesToggle = GObject.registerClass(
class UpdatesToggle extends QuickSettings.QuickMenuToggle {
    _init(ext) {
        super._init({title: 'Mises à jour', iconName: ICON, toggleMode: false});
        this._ext = ext;
        this.connect('clicked', () => this.menu.open());
        this.menu.setHeader(ICON, 'Mises à jour', GLib.get_os_info('PRETTY_NAME') ?? '');

        this._refresh = new St.Button({
            style_class: 'icon-button maj-refresh',
            icon_name: 'view-refresh-symbolic',
            accessible_name: 'Vérifier maintenant',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._refresh.connect('clicked', () => ext.check());
        this.menu.addHeaderSuffix(this._refresh);

        this._buildHero();
        this._buildReboot();
        this._lists = {
            [FEDORA]: new UpdateList('Système Fedora', 'system-software-install-symbolic', rpmRow),
            [FLATPAK]: new UpdateList('Applications Flatpak', 'application-x-addon-symbolic', flatpakRow),
        };
        for (const list of Object.values(this._lists))
            this.menu.addMenuItem(list.item);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._buildSettings();
    }

    _buildHero() {
        const hero = staticItem('maj-hero');
        this._badge = new St.Bin({style_class: 'maj-badge', y_align: Clutter.ActorAlign.START});
        this._badgeIcon = new St.Icon({style_class: 'maj-badge-icon'});
        this._badge.child = this._badgeIcon;
        hero.add_child(this._badge);

        const body = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, style_class: 'maj-hero-body'});
        this._title = label('', 'maj-title');
        this._subtitle = label('', 'maj-subtitle');
        this._subtitle.clutter_text.line_wrap = true;
        this._chips = new St.BoxLayout({style_class: 'maj-chips'});
        this._bar = new BarLevel.BarLevel({style_class: 'maj-progress', x_expand: true});
        this._line = label('', 'maj-line');
        this._primary = new St.Button({style_class: 'maj-primary', can_focus: true, x_align: Clutter.ActorAlign.START});
        this._primary.connect('clicked', () => this._onPrimary());
        for (const actor of [this._title, this._subtitle, this._chips, this._bar, this._line, this._primary])
            body.add_child(actor);
        hero.add_child(body);
        this.menu.addMenuItem(hero);
    }

    _buildReboot() {
        this._reboot = staticItem('maj-reboot');
        this._reboot.add_child(new St.Icon({icon_name: 'system-reboot-symbolic', style_class: 'maj-row-icon', y_align: Clutter.ActorAlign.CENTER}));
        this._rebootText = label('', 'maj-reboot-text', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._rebootText.clutter_text.line_wrap = true;
        this._reboot.add_child(this._rebootText);
        const button = new St.Button({label: 'Redémarrer', style_class: 'maj-secondary', can_focus: true, y_align: Clutter.ActorAlign.CENTER});
        button.connect('clicked', () => {
            Main.panel.closeQuickSettings();
            Gio.Subprocess.new(['gnome-session-quit', '--reboot'], Gio.SubprocessFlags.NONE);
        });
        this._reboot.add_child(button);
        this.menu.addMenuItem(this._reboot);
    }

    _buildSettings() {
        const settings = this._ext.settings;
        const sub = new PopupMenu.PopupSubMenuMenuItem('Réglages', true);
        sub.icon.icon_name = 'emblem-system-symbolic';
        for (const [key, text] of SWITCHES) {
            const item = new PopupMenu.PopupSwitchMenuItem(text, settings.get_boolean(key));
            item.connect('toggled', (_i, state) => settings.set_boolean(key, state));
            settings.connectObject(`changed::${key}`, () => item.setToggleState(settings.get_boolean(key)), item);
            sub.menu.addMenuItem(item);
        }
        sub.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Vérifier toutes les'));
        const intervalItems = INTERVALS.map(hours => {
            const item = new PopupMenu.PopupMenuItem(`${hours} h`);
            item.connect('activate', () => settings.set_int('check-interval-hours', hours));
            sub.menu.addMenuItem(item);
            return [hours, item];
        });
        const syncInterval = () => {
            const current = settings.get_int('check-interval-hours');
            for (const [hours, item] of intervalItems)
                item.setOrnament(hours === current ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NO_DOT);
        };
        settings.connectObject('changed::check-interval-hours', syncInterval, sub);
        syncInterval();
        this.menu.addMenuItem(sub);
    }

    _onPrimary() {
        if (this._ext.count)
            this._ext.install();
        else
            this._ext.check();
    }

    _hero({tone, icon, title, subtitle, chips = [], primary = null}) {
        this._badge.style_class = `maj-badge maj-tone-${tone}`;
        this._badgeIcon.icon_name = icon;
        this._title.text = title;
        this._subtitle.text = subtitle;
        this._subtitle.visible = Boolean(subtitle);
        this._chips.destroy_all_children();
        chips.forEach(c => this._chips.add_child(c));
        this._chips.visible = chips.length > 0;
        this._primary.label = primary ?? '';
        this._primary.visible = Boolean(primary);
    }

    sync() {
        const ext = this._ext;
        const {fedora, flatpak, errors, checking, checkedAt, install, failure, reboot} = ext.state;
        const count = ext.count;
        const errorCount = Object.keys(errors).length;
        const checked = checkedAt ? `Vérifié à ${checkedAt.format('%H:%M')}` : 'Première vérification dans quelques minutes';

        this.checked = count > 0 || Boolean(install);
        this.subtitle = toggleSubtitle({checking, install, count, errors: errorCount});
        this._refresh.reactive = !checking && !install;
        this._refresh.opacity = this._refresh.reactive ? 255 : 110;

        if (install) {
            this._hero({tone: 'accent', icon: 'folder-download-symbolic',
                title: install.steps > 1 ? `Installation ${install.step + 1} sur ${install.steps}` : 'Installation des mises à jour…',
                subtitle: install.label});
        } else if (checking) {
            this._hero({tone: 'neutral', icon: 'view-refresh-symbolic', title: 'Recherche des mises à jour…',
                subtitle: 'Dépôts Fedora et Flathub'});
        } else if (failure) {
            this._hero({tone: 'error', icon: 'dialog-warning-symbolic', title: 'Échec de la mise à jour',
                subtitle: failure, primary: count ? 'Réessayer' : null});
        } else if (count) {
            const chips = [];
            if (fedora.length)
                chips.push(chip(`Fedora ${fedora.length}`));
            if (flatpak.length)
                chips.push(chip(`Flatpak ${flatpak.length}`));
            if (fedora.some(p => KERNEL.test(p.name)))
                chips.push(chip('Noyau', true));
            this._hero({tone: 'accent', icon: ICON, title: plural(count, 'mise à jour disponible', 'mises à jour disponibles'),
                subtitle: checked, chips, primary: 'Tout mettre à jour'});
        } else if (errorCount) {
            this._hero({tone: 'error', icon: 'dialog-warning-symbolic', title: 'Vérification incomplète',
                subtitle: `${checked}. Détail ci-dessous.`, primary: 'Réessayer'});
        } else {
            this._hero({tone: 'success', icon: 'object-select-symbolic', title: 'Votre système est à jour', subtitle: checked});
        }
        this._bar.visible = this._line.visible = Boolean(install);
        if (install) {
            this._bar.value = install.fraction;
            this._line.text = install.line;
        }

        this._reboot.visible = reboot.required && !install;
        this._rebootText.text = reboot.packages.some(p => KERNEL.test(p))
            ? 'Redémarrez pour utiliser le nouveau noyau'
            : 'Redémarrez pour terminer la mise à jour';

        this._lists[FEDORA].sync(fedora, errors[FEDORA] ?? null);
        this._lists[FLATPAK].sync(flatpak, errors[FLATPAK] ?? null);
    }
});

export const UpdatesIndicator = GObject.registerClass(
class UpdatesIndicator extends QuickSettings.SystemIndicator {
    _init(ext) {
        super._init();
        this._ext = ext;
        this.track_hover = true;
        this._icon = this._addIndicator();
        this._icon.icon_name = ICON;
        this._count = label('', 'maj-panel-count', {y_align: Clutter.ActorAlign.CENTER});
        this.add_child(this._count);
        this._toggle = new UpdatesToggle(ext);
        this.quickSettingsItems.push(this._toggle);

        const quickSettings = Main.panel.statusArea.quickSettings;
        quickSettings.menu.connectObject('open-state-changed', (_m, open) => {
            if (open && this.hover)
                this._openToggleMenu();
        }, this);
    }

    openMenu() {
        Main.panel.statusArea.quickSettings.menu.open();
        this._openToggleMenu();
    }

    _openToggleMenu() {
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => this._toggle?.menu.open());
    }

    sync() {
        const ext = this._ext;
        const {install} = ext.state;
        const count = ext.count;
        this._icon.visible = (count > 0 || Boolean(install)) && !Main.sessionMode.isLocked;
        this._count.text = badgeText(count);
        this._count.visible = this._icon.visible && count > 0 && ext.settings.get_boolean('show-update-count');
        this._toggle.sync();
    }

    destroy() {
        Main.panel.statusArea.quickSettings.menu.disconnectObject(this);
        this.quickSettingsItems.forEach(item => item.destroy());
        this._toggle = null;
        super.destroy();
    }
});
