import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {label, resize, reveal, switchRow, vbox} from './ui.js';

const INTERVALS = [1, 6, 12, 24];
const SWITCHES = [
    ['check-fedora', 'Paquets système Fedora'],
    ['check-flatpak', 'Applications Flatpak'],
    ['notify-updates', 'Notifier les nouvelles mises à jour'],
    ['show-update-count', 'Nombre à côté de l\'icône'],
];

function intervalRow(settings, owner) {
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
    settings.connectObject('changed::check-interval-hours', () => syncInterval(true), owner);
    segments.connect('notify::allocation', () => moveThumb(false));
    syncInterval(false);
    intervals.add_child(track);
    return intervals;
}

function hourGrid(settings) {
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
    return grid;
}

export function buildSettings(settings, container, isOpen) {
    const box = vbox('maj-card maj-settings');
    for (const [key, text] of SWITCHES)
        box.add_child(switchRow(settings, key, text));
    box.add_child(intervalRow(settings, box));

    box.add_child(switchRow(settings, 'auto-update', 'Mise à jour automatique'));
    const auto = vbox('maj-auto');
    auto.add_child(label('Aux heures choisies', 'maj-setting-hint maj-auto-hint'));
    const grid = hourGrid(settings);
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
