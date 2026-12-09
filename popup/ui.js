import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {isKernel, versionText} from '../text.js';

const {gettext: _} = Extension.defineTranslationFunctions(import.meta.url);

export const ICON = 'software-update-available-symbolic';
export const askReboot = () => Gio.Subprocess.new(['gnome-session-quit', '--reboot'], Gio.SubprocessFlags.NONE);
export const EASE = Clutter.AnimationMode.EASE_OUT_QUAD;

export function reveal(actor, delay = 0) {
    actor.remove_all_transitions();
    actor.opacity = 0;
    actor.translation_y = 14;
    actor.ease({opacity: 255, translation_y: 0, delay, duration: 260, mode: EASE});
}

export function resize(actor, change) {
    const from = actor.height;
    const width = actor.width;
    actor.remove_transition('height');
    actor.height = -1;
    change();
    const [, to] = actor.get_preferred_height(width);
    actor.height = from;
    actor.ease({height: to, duration: 220, mode: EASE, onStopped: () => actor.set_height(-1)});
}

export function swap(from, to, container) {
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

export const label = (text, style_class, params = {}) => new St.Label({text, style_class, ...params});
export const icon = (icon_name, style_class) => new St.Icon({icon_name, style_class, y_align: Clutter.ActorAlign.CENTER});
export const vbox = (style_class, params = {}) => new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class, ...params});

export function switchRow(settings, key, text, hint = null) {
    const row = new St.Button({style_class: 'maj-setting popup-menu-item', can_focus: true, x_expand: true});
    const inner = new St.BoxLayout({x_expand: true});
    const texts = vbox(null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    texts.add_child(label(text, null));
    if (hint)
        texts.add_child(label(hint, 'maj-setting-hint device-subtitle'));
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

export function chip(text, accent = false) {
    return label(text, accent ? 'maj-chip maj-chip-accent' : 'maj-chip prompt-dialog-info-label', {y_align: Clutter.ActorAlign.CENTER});
}

export function iconButton(icon_name, accessible_name, onClick) {
    const button = new St.Button({style_class: 'button maj-icon-button', icon_name, accessible_name, can_focus: true, y_align: Clutter.ActorAlign.START});
    button.connect('clicked', onClick);
    return button;
}

export function updateRow(iconName, title, subtitle, tag) {
    const row = new St.BoxLayout({style_class: 'maj-row popup-menu-item', track_hover: true, reactive: true});
    row.add_child(icon(iconName, 'maj-row-icon'));
    const text = vbox(null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    text.add_child(label(title, 'maj-row-title'));
    if (subtitle)
        text.add_child(label(subtitle, 'maj-row-subtitle device-subtitle'));
    row.add_child(text);
    if (tag)
        row.add_child(chip(tag));
    return row;
}

export const rpmRow = p => updateRow(
    isKernel(p.name) ? 'computer-symbolic' : 'package-x-generic-symbolic', p.name, versionText(p.old, p.version) || _('New version'), null);

export const flatpakRow = a => updateRow(
    'application-x-addon-symbolic',
    a.name, `${versionText(a.old, a.version) || _('New version')} · ${a.id}`, a.installation === 'user' ? _('User') : null);
