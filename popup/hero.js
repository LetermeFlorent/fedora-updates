import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as BarLevel from 'resource:///org/gnome/shell/ui/barLevel.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {EASE, chip, iconButton, label, reveal, vbox} from './ui.js';

const {gettext: _} = Extension.defineTranslationFunctions(import.meta.url);

const GEAR = 'emblem-system-symbolic';

export class Hero {
    constructor(dialog, onRefresh, onGear) {
        this._dialog = dialog;
        this.actor = new St.BoxLayout({style_class: 'maj-hero keyboard-brightness-level'});
        const body = vbox('maj-hero-body', {x_expand: true});
        this._title = label('', 'maj-title');
        this._title.clutter_text.line_wrap = true;
        this._subtitle = label('', 'maj-subtitle device-subtitle');
        this._subtitle.clutter_text.line_wrap = true;
        this._chips = new St.BoxLayout({style_class: 'maj-chips'});
        this._bar = new BarLevel.BarLevel({style_class: 'slider maj-progress', x_expand: true});
        this._line = label('', 'maj-line device-subtitle');
        this._line.clutter_text.ellipsize = 3;
        for (const actor of [this._title, this._subtitle, this._chips, this._bar, this._line])
            body.add_child(actor);
        this.actor.add_child(body);

        this.refresh = iconButton('view-refresh-symbolic', _('Check now'), onRefresh);
        this.gear = new St.Button({style_class: 'button maj-icon-button maj-gear', accessible_name: _('Settings'), can_focus: true, toggle_mode: true, y_align: Clutter.ActorAlign.START});
        const gearBox = new St.BoxLayout({style_class: 'maj-gear-box'});
        this._gearIcon = new St.Icon({icon_name: GEAR, y_align: Clutter.ActorAlign.CENTER});
        this._gearIcon.set_pivot_point(0.5, 0.5);
        this._gearLabel = label(_('Back'), 'maj-gear-label', {y_align: Clutter.ActorAlign.CENTER, visible: false});
        gearBox.add_child(this._gearIcon);
        gearBox.add_child(this._gearLabel);
        this.gear.child = gearBox;
        this.gear.connect('clicked', onGear);
        this.actor.add_child(this.refresh);
        this.actor.add_child(this.gear);
    }

    gearLook(on, animate) {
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

    show({tone, title, subtitle, chips = []}) {
        const {OPENED, OPENING} = ModalDialog.State;
        this._title.style_class = `maj-title maj-tone-${tone}${tone === 'error' ? ' caps-lock-warning-label' : ''}`;
        if (this._title.text !== title && this._dialog.state === OPENED)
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
        const open = [OPENED, OPENING].includes(this._dialog.state);
        chips.forEach(([text, accent], i) => {
            const actor = chip(text, accent);
            this._chips.add_child(actor);
            if (open)
                reveal(actor, 60 * i);
        });
    }

    busy(checking, install) {
        this.refresh.reactive = !checking && !install;
        this.refresh.opacity = this.refresh.reactive ? 255 : 160;
        this._spin(checking);
        this._bar.visible = this._line.visible = Boolean(install);
        if (install) {
            this._bar.value = install.fraction;
            this._line.text = install.line;
        }
    }

    _spin(on) {
        const iconActor = this.refresh.child;
        if (on === this._spinning || !iconActor)
            return;
        this._spinning = on;
        iconActor.set_pivot_point(0.5, 0.5);
        iconActor.remove_all_transitions();
        iconActor.rotation_angle_z = 0;
        if (on)
            iconActor.ease({rotation_angle_z: 360, duration: 900, repeatCount: -1, mode: Clutter.AnimationMode.LINEAR});
    }
}
