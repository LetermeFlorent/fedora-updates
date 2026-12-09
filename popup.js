import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as BarLevel from 'resource:///org/gnome/shell/ui/barLevel.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {FEDORA, FLATPAK} from './backend.js';
import {badgeText, isKernel, plural, versionText} from './text.js';

export const ICON = 'software-update-available-symbolic';
export const askReboot = () => Gio.Subprocess.new(['gnome-session-quit', '--reboot'], Gio.SubprocessFlags.NONE);
const GEAR = 'emblem-system-symbolic';
const PAGE_ROWS = 40;
const INTERVALS = [1, 6, 12, 24];
const SWITCHES = [
    ['check-fedora', 'Paquets système Fedora'],
    ['check-flatpak', 'Applications Flatpak'],
    ['notify-updates', 'Notifier les nouvelles mises à jour'],
    ['show-update-count', 'Nombre à côté de l\'icône'],
];

const EASE = Clutter.AnimationMode.EASE_OUT_QUAD;

function reveal(actor, delay = 0) {
    actor.remove_all_transitions();
    actor.opacity = 0;
    actor.translation_y = 14;
    actor.ease({opacity: 255, translation_y: 0, delay, duration: 260, mode: EASE});
}

function resize(actor, change) {
    const from = actor.height;
    actor.remove_transition('height');
    actor.height = -1;
    change();
    const [, to] = actor.get_preferred_height(actor.width);
    actor.height = from;
    actor.ease({height: to, duration: 220, mode: EASE, onStopped: () => actor.set_height(-1)});
}

function swap(from, to, container) {
    from.remove_all_transitions();
    from.ease({opacity: 0, duration: 120, mode: EASE, onComplete: () => {
        resize(container, () => {
            from.hide();
            from.opacity = 255;
            to.show();
        });
        reveal(to);
    }});
}

const label = (text, style_class, params = {}) => new St.Label({text, style_class, ...params});
const icon = (icon_name, style_class) => new St.Icon({icon_name, style_class, y_align: Clutter.ActorAlign.CENTER});
const vbox = (style_class, params = {}) => new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class, ...params});

function switchRow(settings, key, text, hint = null) {
    const row = new St.Button({style_class: 'maj-setting', can_focus: true, x_expand: true});
    const inner = new St.BoxLayout({x_expand: true});
    const texts = vbox(null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    texts.add_child(label(text, null));
    if (hint)
        texts.add_child(label(hint, 'maj-setting-hint'));
    inner.add_child(texts);
    const toggle = new PopupMenu.Switch(settings.get_boolean(key));
    toggle.reactive = false;
    toggle.y_align = Clutter.ActorAlign.CENTER;
    inner.add_child(toggle);
    row.child = inner;
    row.connect('clicked', () => settings.set_boolean(key, !settings.get_boolean(key)));
    settings.connectObject(`changed::${key}`, () => (toggle.state = settings.get_boolean(key)), row);
    return row;
}

function chip(text, accent = false) {
    return label(text, accent ? 'maj-chip maj-chip-accent' : 'maj-chip', {y_align: Clutter.ActorAlign.CENTER});
}

function iconButton(icon_name, accessible_name, onClick) {
    const button = new St.Button({style_class: 'maj-icon-button', icon_name, accessible_name, can_focus: true, y_align: Clutter.ActorAlign.START});
    button.connect('clicked', onClick);
    return button;
}

function updateRow(iconName, title, subtitle, tag) {
    const row = new St.BoxLayout({style_class: 'maj-row', track_hover: true, reactive: true});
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
    isKernel(p.name) ? 'computer-symbolic' : 'package-x-generic-symbolic', p.name, versionText(p.old, p.version), null);

const flatpakRow = a => updateRow(
    'application-x-addon-symbolic',
    a.name, `${versionText(a.old, a.version)} · ${a.id}`, a.installation === 'user' ? 'Utilisateur' : null);

class Section {
    constructor(title, iconName, rowFor, onExpand, container, onInstall) {
        this.actor = vbox('maj-section');
        this._onExpand = onExpand;
        this._container = container;
        const head = new St.BoxLayout({style_class: 'maj-section-head-box', x_expand: true});
        head.add_child(icon(iconName, 'maj-section-icon'));
        this._title = label(title, 'maj-section-title', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        head.add_child(this._title);
        this._count = chip('');
        head.add_child(this._count);
        this._install = new St.Button({style_class: 'maj-section-install', label: 'Mettre à jour', can_focus: true, y_align: Clutter.ActorAlign.CENTER});
        this._install.connect('clicked', () => onInstall());
        head.add_child(this._install);
        this._arrow = icon('pan-end-symbolic', 'maj-section-arrow');
        this._arrow.set_pivot_point(0.5, 0.5);
        head.add_child(this._arrow);
        this._head = new St.Button({style_class: 'maj-section-head', child: head, can_focus: true, x_expand: true});
        this._head.connect('clicked', () => this.expand(!this._card.visible));
        this.actor.add_child(this._head);
        this._rows = vbox(null, {x_expand: true});
        this._card = new St.Bin({style_class: 'maj-card', x_expand: true});
        const scroll = new St.ScrollView({style_class: 'maj-card-scroll', x_expand: true, hscrollbar_policy: St.PolicyType.NEVER, child: this._rows});
        this._card.child = scroll;
        const adjustment = scroll.vadjustment;
        adjustment.connect('notify::value', () => {
            if (adjustment.value + adjustment.page_size >= adjustment.upper - 120)
                this._more(true);
        });
        this.actor.add_child(this._card);
        this._card.hide();
        this._rowFor = rowFor;
        this._items = null;
        this._error = null;
    }

    sync(items, error, busy) {
        this.actor.visible = items.length > 0 || Boolean(error);
        const install = items.length > 0 && !error && !busy;
        if (install && !this._install.visible && this.actor.visible) {
            this._install.opacity = 0;
            this._install.ease({opacity: 255, duration: 200, mode: EASE});
        }
        this._install.visible = install;
        if (items === this._items && error === this._error)
            return;
        this._items = items;
        this._error = error;
        const key = error ?? JSON.stringify(items);
        if (key === this._key)
            return;
        this._key = key;
        this._rows.destroy_all_children();
        this._count.text = error ? 'erreur' : badgeText(items.length);
        if (error) {
            this._rows.add_child(updateRow('dialog-warning-symbolic', 'Vérification impossible', error, null));
            return;
        }
        this._shown = 0;
        this._more(false);
    }

    _more(animate) {
        if (this._error || !this._items || this._shown >= this._items.length)
            return;
        const page = this._items.slice(this._shown, this._shown + PAGE_ROWS);
        this._shown += page.length;
        page.forEach((entry, i) => {
            const row = this._rowFor(entry);
            this._rows.add_child(row);
            if (animate)
                reveal(row, i * 15);
        });
    }

    fold() {
        if (!this._card.visible)
            return;
        this._head.remove_style_pseudo_class('checked');
        this._arrow.remove_all_transitions();
        this._arrow.ease({rotation_angle_z: 0, duration: 200, mode: EASE});
        this._card.hide();
    }

    expand(open, animate = true) {
        this._head[open ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('checked');
        this._arrow.remove_all_transitions();
        const angle = open ? 90 : 0;
        if (animate)
            this._arrow.ease({rotation_angle_z: angle, duration: 200, mode: EASE});
        else
            this._arrow.rotation_angle_z = angle;
        const apply = () => {
            this._card.visible = open;
            if (open)
                this._onExpand?.(this);
        };
        if (animate && this._container)
            resize(this._container, apply);
        else
            apply();
        if (open && animate) {
            reveal(this._card);
            this._rows.get_children().slice(0, 12).forEach((row, i) => reveal(row, 40 + i * 25));
        }
    }
}

export class UpdatesPopup {
    constructor(ext) {
        this._ext = ext;
        this._dialog = new ModalDialog.ModalDialog({styleClass: 'maj-dialog', destroyOnClose: false});
        const content = this._dialog.contentLayout;
        content.clip_to_allocation = true;
        content.add_child(this._buildHero());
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

        this._settingsBox = this._buildSettings();
        content.add_child(this._settingsBox);
        this._settingsBox.hide();
    }

    _buildHero() {
        const hero = new St.BoxLayout({style_class: 'maj-hero'});
        this._heroBox = hero;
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
        this._gear = new St.Button({style_class: 'maj-icon-button maj-gear', accessible_name: 'Réglages', can_focus: true, toggle_mode: true, y_align: Clutter.ActorAlign.START});
        const gearBox = new St.BoxLayout({style_class: 'maj-gear-box'});
        this._gearIcon = new St.Icon({icon_name: GEAR, y_align: Clutter.ActorAlign.CENTER});
        this._gearIcon.set_pivot_point(0.5, 0.5);
        this._gearLabel = label('Retour', 'maj-gear-label', {y_align: Clutter.ActorAlign.CENTER, visible: false});
        gearBox.add_child(this._gearIcon);
        gearBox.add_child(this._gearLabel);
        this._gear.child = gearBox;
        this._gear.connect('clicked', () => this._toggleSettings());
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
            askReboot();
        });
        this._reboot.add_child(button);
        return this._reboot;
    }

    _buildSettings() {
        const settings = this._ext.settings;
        const box = vbox('maj-card maj-settings');
        for (const [key, text] of SWITCHES)
            box.add_child(switchRow(settings, key, text));
        const intervals = new St.BoxLayout({style_class: 'maj-setting'});
        intervals.add_child(label('Vérifier toutes les', null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
        const segments = new St.BoxLayout({style_class: 'maj-segment-row'});
        const thumb = new St.Widget({style_class: 'maj-segment-thumb'});
        const track = new St.Widget({style_class: 'maj-segments', layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        track.add_child(thumb);
        track.add_child(segments);
        const buttons = INTERVALS.map(hours => {
            const button = new St.Button({label: `${hours} h`, style_class: 'maj-segment', can_focus: true});
            button.connect('clicked', () => settings.set_int('check-interval-hours', hours));
            segments.add_child(button);
            return [hours, button];
        });
        const moveThumb = animate => {
            const current = settings.get_int('check-interval-hours');
            const button = buttons.find(([hours]) => hours === current)?.[1];
            thumb.visible = Boolean(button);
            if (!button?.has_allocation())
                return;
            thumb.y = segments.y;
            thumb.height = segments.height;
            const target = {x: segments.x + button.x, width: button.width};
            if (animate) {
                thumb.ease({...target, duration: 260, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
            } else if (!thumb.get_transition('x')) {
                thumb.x = target.x;
                thumb.width = target.width;
            }
        };
        const syncInterval = animate => {
            const current = settings.get_int('check-interval-hours');
            for (const [hours, button] of buttons)
                button.checked = hours === current;
            moveThumb(animate);
        };
        settings.connectObject('changed::check-interval-hours', () => syncInterval(true), box);
        segments.connect('notify::allocation', () => moveThumb(false));
        syncInterval(false);
        intervals.add_child(track);
        box.add_child(intervals);

        box.add_child(switchRow(settings, 'auto-update', 'Mise à jour automatique'));
        const auto = vbox('maj-auto');
        auto.add_child(label('Aux heures choisies', 'maj-setting-hint maj-auto-hint'));
        const grid = vbox('maj-hours');
        for (const start of [0, 12]) {
            const line = new St.BoxLayout({style_class: 'maj-hours-row'});
            for (let hour = start; hour < start + 12; hour++) {
                const button = new St.Button({label: String(hour), style_class: 'maj-hour', can_focus: true, toggle_mode: true, x_expand: true});
                button.connect('clicked', () => {
                    const hours = new Set(settings.get_value('auto-update-hours').deepUnpack());
                    if (button.checked)
                        hours.add(hour);
                    else
                        hours.delete(hour);
                    settings.set_value('auto-update-hours', new GLib.Variant('ai', [...hours].sort((a, b) => a - b)));
                });
                line.add_child(button);
            }
            grid.add_child(line);
        }
        auto.add_child(grid);
        auto.add_child(switchRow(settings, 'auto-update-admin', 'Inclure les mises à jour administrateur', 'Le mot de passe sera demandé à l\'heure choisie'));
        box.add_child(auto);
        const syncHours = () => {
            const hours = settings.get_value('auto-update-hours').deepUnpack();
            grid.get_children().flatMap(l => l.get_children()).forEach((b, hour) => (b.checked = hours.includes(hour)));
        };
        const syncAuto = animate => {
            const on = settings.get_boolean('auto-update');
            if (on === auto.visible)
                return;
            if (!animate || !this.isOpen) {
                auto.visible = on;
                return;
            }
            resize(this._dialog.contentLayout, () => (auto.visible = on));
            if (on)
                reveal(auto);
        };
        settings.connectObject('changed::auto-update-hours', syncHours, 'changed::auto-update', () => syncAuto(true), box);
        syncHours();
        auto.visible = settings.get_boolean('auto-update');
        return box;
    }

    _toggleSettings() {
        const on = this._gear.checked;
        if (on)
            swap(this._scroll, this._settingsBox, this._dialog.contentLayout);
        else
            swap(this._settingsBox, this._scroll, this._dialog.contentLayout);
        this._gearLook(on, true);
    }

    _gearLook(on, animate) {
        const iconActor = this._gearIcon;
        iconActor.remove_all_transitions();
        const apply = () => {
            iconActor.icon_name = on ? 'go-previous-symbolic' : GEAR;
            this._gearLabel.visible = on;
        };
        if (!animate) {
            apply();
            iconActor.rotation_angle_z = 0;
            iconActor.opacity = 255;
            return;
        }
        iconActor.ease({opacity: 0, rotation_angle_z: on ? 90 : -90, duration: 110, mode: EASE, onComplete: () => {
            apply();
            iconActor.rotation_angle_z = on ? -90 : 90;
            iconActor.ease({opacity: 255, rotation_angle_z: 0, duration: 160, mode: EASE});
            if (on)
                reveal(this._gearLabel);
        }});
    }

    _hero({tone, title, subtitle, chips = []}) {
        this._title.style_class = `maj-title maj-tone-${tone}`;
        if (this._title.text !== title && this._dialog.state === ModalDialog.State.OPENED)
            reveal(this._title);
        this._title.text = title;
        this._subtitle.text = subtitle;
        this._subtitle.visible = Boolean(subtitle);
        this._chips.visible = chips.length > 0;
        const key = JSON.stringify(chips);
        if (key === this._chipsKey)
            return;
        this._chipsKey = key;
        this._chips.destroy_all_children();
        chips.forEach(([text, accent], i) => {
            const actor = chip(text, accent);
            this._chips.add_child(actor);
            if (this.isOpen)
                reveal(actor, 60 * i);
        });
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
        this._gearLook(false, false);
        this._settingsBox.hide();
        this._scroll.show();
        this._dialog.open();
        [this._heroBox, this._reboot, this._scroll].forEach((actor, i) => reveal(actor, 80 + i * 70));
        Object.values(this._sections).forEach(s => s.expand(false, false));
    }

    _spin(on) {
        const iconActor = this._refresh.child;
        if (on === this._spinning || !iconActor)
            return;
        this._spinning = on;
        iconActor.set_pivot_point(0.5, 0.5);
        iconActor.remove_all_transitions();
        iconActor.rotation_angle_z = 0;
        if (on)
            iconActor.ease({rotation_angle_z: 360, duration: 900, repeatCount: -1, mode: Clutter.AnimationMode.LINEAR});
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

        this._refresh.reactive = !checking && !install;
        this._refresh.opacity = this._refresh.reactive ? 255 : 160;
        this._spin(checking);

        if (install) {
            this._hero({tone: 'accent',
                title: install.steps > 1 ? `Installation ${install.step + 1} sur ${install.steps}` : 'Installation des mises à jour…',
                subtitle: install.label});
        } else if (checking) {
            this._hero({tone: 'neutral', title: 'Recherche des mises à jour…',
                subtitle: 'Dépôts Fedora et Flathub'});
        } else if (failure) {
            this._hero({tone: 'error', title: 'Échec de la mise à jour', subtitle: failure});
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
            this._hero({tone: 'accent', title: plural(count, 'mise à jour disponible', 'mises à jour disponibles'),
                subtitle: checked, chips});
            primary = 'Tout mettre à jour';
        } else if (errorCount) {
            this._hero({tone: 'error', title: 'Vérification incomplète',
                subtitle: `${checked}. Détail ci-dessous.`});
            primary = 'Réessayer';
        } else {
            this._hero({tone: 'success', title: 'Votre système est à jour', subtitle: checked});
        }
        this._buttons(primary);
        this._bar.visible = this._line.visible = Boolean(install);
        if (install) {
            this._bar.value = install.fraction;
            this._line.text = install.line;
        }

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
