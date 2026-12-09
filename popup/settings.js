import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {label, resize, reveal, switchRow, vbox} from './ui.js';

const {gettext: _} = Extension.defineTranslationFunctions(import.meta.url);

const INTERVALS = [1, 6, 12, 24];

function intervalRow(settings, owner) {
    const intervals = new St.BoxLayout({style_class: 'maj-setting'});
    intervals.add_child(label(_('Check every'), null, {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
    const segments = new St.BoxLayout({style_class: 'maj-segment-row'});
    const thumb = new St.Widget({style_class: 'maj-segment-thumb'});
    const track = new St.Widget({style_class: 'maj-segments prompt-dialog-info-label', layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
    track.add_child(thumb);
    track.add_child(segments);
    const buttons = INTERVALS.map(hours => {
        const button = new St.Button({label: _('%d h').format(hours), style_class: 'maj-segment', can_focus: true});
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
    settings.connectObject('changed::check-interval-hours', () => syncInterval(true), owner);
    segments.connect('notify::allocation', () => moveThumb(false));
    syncInterval(false);
    intervals.add_child(track);
    return intervals;
}

function hourGrid(settings) {
    const grid = vbox('maj-hours keyboard-brightness-level');
    for (const start of [0, 12]) {
        const line = new St.BoxLayout({style_class: 'maj-hours-row'});
        for (let hour = start; hour < start + 12; hour++) {
            const button = new St.Button({label: String(hour), style_class: 'button maj-hour', can_focus: true, toggle_mode: true, x_expand: true});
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
    return grid;
}

export function buildSettings(settings, container, isOpen) {
    const box = vbox('maj-card maj-settings prompt-dialog-info-label');
    const switches = [
        ['check-fedora', _('Fedora system packages')],
        ['check-flatpak', _('Flatpak apps')],
        ['notify-updates', _('Notify about new updates')],
        ['show-update-count', _('Count next to the icon')],
    ];
    for (const [key, text] of switches)
        box.add_child(switchRow(settings, key, text));
    box.add_child(intervalRow(settings, box));

    box.add_child(switchRow(settings, 'auto-update', _('Automatic updates')));
    const auto = vbox('maj-auto');
    auto.add_child(label(_('At the chosen hours'), 'maj-setting-hint maj-auto-hint device-subtitle'));
    const grid = hourGrid(settings);
    auto.add_child(grid);
    auto.add_child(switchRow(settings, 'auto-update-admin', _('Include admin updates'), _('The password will be asked at the chosen hour')));
    box.add_child(auto);
    const syncHours = () => {
        const hours = settings.get_value('auto-update-hours').deepUnpack();
        grid.get_children().flatMap(l => l.get_children()).forEach((b, hour) => (b.checked = hours.includes(hour)));
    };
    const syncAuto = animate => {
        const on = settings.get_boolean('auto-update');
        if (on === auto.visible)
            return;
        if (!animate || !isOpen()) {
            auto.visible = on;
            return;
        }
        resize(container, () => (auto.visible = on));
        if (on)
            reveal(auto);
    };
    settings.connectObject('changed::auto-update-hours', syncHours, 'changed::auto-update', () => syncAuto(true), box);
    syncHours();
    auto.visible = settings.get_boolean('auto-update');
    return box;
}
