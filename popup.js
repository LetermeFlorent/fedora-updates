import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as BarLevel from 'resource:///org/gnome/shell/ui/barLevel.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {FEDORA, FLATPAK} from './backend.js';
import {plural, versionText} from './text.js';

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
const icon = (icon_name, style_class) => new St.Icon({icon_name, style_class, y_align: Clutter.ActorAlign.CENTER});
const vbox = (style_class, params = {}) => new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class, ...params});

function chip(text, accent = false) {
    return label(text, accent ? 'maj-chip maj-chip-accent' : 'maj-chip', {y_align: Clutter.ActorAlign.CENTER});
}

function iconButton(icon_name, accessible_name, onClick) {
    const button = new St.Button({style_class: 'maj-icon-button', icon_name, accessible_name, can_focus: true, y_align: Clutter.ActorAlign.START});
    button.connect('clicked', onClick);
    return button;
}

function updateRow(iconName, title, subtitle, tag) {
    const row = new St.BoxLayout({style_class: 'maj-row'});
    row.add_child(icon(iconName, 'maj-row-icon'));
    const text = vbox(null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    text.add_child(label(title, 'maj-row-title'));
    if (subtitle)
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

class Section {
    constructor(title, iconName, rowFor) {
        this.actor = vbox('maj-section');
        const head = new St.BoxLayout({style_class: 'maj-section-head'});
        head.add_child(icon(iconName, 'maj-section-icon'));
        this._title = label(title, 'maj-section-title', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        head.add_child(this._title);
        this._count = chip('');
        head.add_child(this._count);
        this.actor.add_child(head);
        this._rows = vbox('maj-card');
        this.actor.add_child(this._rows);
        this._rowFor = rowFor;
        this._items = null;
        this._error = null;
    }

    sync(items, error) {
        this.actor.visible = items.length > 0 || Boolean(error);
        if (items === this._items && error === this._error)
            return;
        this._items = items;
        this._error = error;
        this._rows.destroy_all_children();
        this._count.text = error ? 'erreur' : `${items.length}`;
        if (error) {
            this._rows.add_child(updateRow('dialog-warning-symbolic', 'Vérification impossible', error, null));
            return;
        }
        for (const entry of items.slice(0, MAX_ROWS))
            this._rows.add_child(this._rowFor(entry));
        if (items.length > MAX_ROWS)
            this._rows.add_child(updateRow('view-more-symbolic', `Et ${plural(items.length - MAX_ROWS, 'autre', 'autres')}`, '', null));
    }
}

export class UpdatesPopup {
    constructor(ext) {
        this._ext = ext;
        this._dialog = new ModalDialog.ModalDialog({styleClass: 'maj-dialog', destroyOnClose: false});
        const content = this._dialog.contentLayout;
        content.add_child(this._buildHero());
        content.add_child(this._buildReboot());

        this._sections = {
            [FEDORA]: new Section('Système Fedora', 'system-software-install-symbolic', rpmRow),
            [FLATPAK]: new Section('Applications Flatpak', 'application-x-addon-symbolic', flatpakRow),
        };
        const lists = vbox('maj-lists');
        Object.values(this._sections).forEach(s => lists.add_child(s.actor));
        this._scroll = new St.ScrollView({style_class: 'maj-scroll', hscrollbar_policy: St.PolicyType.NEVER, child: lists});
        content.add_child(this._scroll);

        this._settingsBox = this._buildSettings();
        content.add_child(this._settingsBox);
        this._settingsBox.hide();
    }

    _buildHero() {
        const hero = new St.BoxLayout({style_class: 'maj-hero'});
        this._badge = new St.Bin({style_class: 'maj-badge', y_align: Clutter.ActorAlign.START});
        this._badgeIcon = new St.Icon({style_class: 'maj-badge-icon'});
        this._badge.child = this._badgeIcon;
        hero.add_child(this._badge);

        const body = vbox('maj-hero-body', {x_expand: true});
        this._title = label('', 'maj-title');
        this._title.clutter_text.line_wrap = true;
        this._subtitle = label('', 'maj-subtitle');
        this._subtitle.clutter_text.line_wrap = true;
        this._chips = new St.BoxLayout({style_class: 'maj-chips'});
        this._bar = new BarLevel.BarLevel({style_class: 'maj-progress', x_expand: true});
        this._line = label('', 'maj-line');
        this._line.clutter_text.ellipsize = 3;
        for (const actor of [this._title, this._subtitle, this._chips, this._bar, this._line])
            body.add_child(actor);
        hero.add_child(body);

        this._refresh = iconButton('view-refresh-symbolic', 'Vérifier maintenant', () => this._ext.check());
        this._gear = iconButton('emblem-system-symbolic', 'Réglages', () => this._toggleSettings());
        this._gear.toggle_mode = true;
        hero.add_child(this._refresh);
        hero.add_child(this._gear);
        return hero;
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
            Gio.Subprocess.new(['gnome-session-quit', '--reboot'], Gio.SubprocessFlags.NONE);
        });
        this._reboot.add_child(button);
        return this._reboot;
    }

    _buildSettings() {
        const settings = this._ext.settings;
        const box = vbox('maj-card maj-settings');
        for (const [key, text] of SWITCHES) {
            const row = new St.Button({style_class: 'maj-setting', can_focus: true, x_expand: true});
            const inner = new St.BoxLayout({x_expand: true});
            inner.add_child(label(text, null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
            const toggle = new PopupMenu.Switch(settings.get_boolean(key));
            toggle.reactive = false;
            inner.add_child(toggle);
            row.child = inner;
            row.connect('clicked', () => settings.set_boolean(key, !settings.get_boolean(key)));
            settings.connectObject(`changed::${key}`, () => (toggle.state = settings.get_boolean(key)), row);
            box.add_child(row);
        }
        const intervals = new St.BoxLayout({style_class: 'maj-setting'});
        intervals.add_child(label('Vérifier toutes les', null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
        const segments = new St.BoxLayout({style_class: 'maj-segments'});
        const buttons = INTERVALS.map(hours => {
            const button = new St.Button({label: `${hours} h`, style_class: 'maj-segment', can_focus: true});
            button.connect('clicked', () => settings.set_int('check-interval-hours', hours));
            segments.add_child(button);
            return [hours, button];
        });
        const syncInterval = () => {
            const current = settings.get_int('check-interval-hours');
            for (const [hours, button] of buttons)
                button.checked = hours === current;
        };
        settings.connectObject('changed::check-interval-hours', syncInterval, box);
        syncInterval();
        intervals.add_child(segments);
        box.add_child(intervals);
        return box;
    }

    _toggleSettings() {
        this._settingsBox.visible = this._gear.checked;
        this._scroll.visible = !this._gear.checked;
    }

    _hero({tone, icon: iconName, title, subtitle, chips = []}) {
        this._badge.style_class = `maj-badge maj-tone-${tone}`;
        this._badgeIcon.icon_name = iconName;
        this._title.text = title;
        this._subtitle.text = subtitle;
        this._subtitle.visible = Boolean(subtitle);
        this._chips.destroy_all_children();
        chips.forEach(c => this._chips.add_child(c));
        this._chips.visible = chips.length > 0;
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
        this._toggleSettings();
        this._dialog.open();
    }

    close() {
        this._dialog.close();
    }

    sync() {
        const ext = this._ext;
        const {fedora, flatpak, errors, checking, checkedAt, install, failure, reboot} = ext.state;
        const count = ext.count;
        const errorCount = Object.keys(errors).length;
        const checked = checkedAt ? `Vérifié à ${checkedAt.format('%H:%M')}` : 'Première vérification dans quelques minutes';
        let primary = null;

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
            this._hero({tone: 'error', icon: 'dialog-warning-symbolic', title: 'Échec de la mise à jour', subtitle: failure});
            primary = count ? 'Réessayer' : null;
        } else if (count) {
            const chips = [];
            if (fedora.length)
                chips.push(chip(`Fedora ${fedora.length}`));
            if (flatpak.length)
                chips.push(chip(`Flatpak ${flatpak.length}`));
            if (fedora.some(p => KERNEL.test(p.name)))
                chips.push(chip('Noyau', true));
            this._hero({tone: 'accent', icon: ICON, title: plural(count, 'mise à jour disponible', 'mises à jour disponibles'),
                subtitle: checked, chips});
            primary = 'Tout mettre à jour';
        } else if (errorCount) {
            this._hero({tone: 'error', icon: 'dialog-warning-symbolic', title: 'Vérification incomplète',
                subtitle: `${checked}. Détail ci-dessous.`});
            primary = 'Réessayer';
        } else {
            this._hero({tone: 'success', icon: 'object-select-symbolic', title: 'Votre système est à jour', subtitle: checked});
        }
        this._buttons(primary);
        this._bar.visible = this._line.visible = Boolean(install);
        if (install) {
            this._bar.value = install.fraction;
            this._line.text = install.line;
        }

        this._reboot.visible = reboot.required && !install;
        this._rebootText.text = reboot.packages.some(p => KERNEL.test(p))
            ? 'Redémarrez pour utiliser le nouveau noyau'
            : 'Redémarrez pour terminer la mise à jour';

        this._sections[FEDORA].sync(fedora, errors[FEDORA] ?? null);
        this._sections[FLATPAK].sync(flatpak, errors[FLATPAK] ?? null);
    }

    destroy() {
        this._dialog.destroy();
        this._dialog = null;
    }
}

export function openSoon(popup) {
    GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => popup.open());
}
