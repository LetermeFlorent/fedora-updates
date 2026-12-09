import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {badgeText} from '../text.js';
import {EASE, chip, icon, label, resize, reveal, updateRow, vbox} from './ui.js';

const {gettext: _} = Extension.defineTranslationFunctions(import.meta.url);

const PAGE_ROWS = 40;

export class Section {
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
        this._install = new St.Button({style_class: 'button default maj-section-install', label: _('Update'), can_focus: true, y_align: Clutter.ActorAlign.CENTER});
        this._install.connect('clicked', () => onInstall());
        head.add_child(this._install);
        this._arrow = icon('pan-end-symbolic', 'maj-section-arrow');
        this._arrow.set_pivot_point(0.5, 0.5);
        head.add_child(this._arrow);
        this._head = new St.Button({style_class: 'button maj-section-head', child: head, can_focus: true, x_expand: true});
        this._head.connect('clicked', () => this.expand(!this._card.visible));
        this.actor.add_child(this._head);
        this._rows = vbox('maj-rows', {x_expand: true});
        this._card = new St.Bin({style_class: 'maj-card prompt-dialog-info-label', x_expand: true});
        const scroll = new St.ScrollView({style_class: 'maj-card-scroll', x_expand: true, hscrollbar_policy: St.PolicyType.NEVER, child: this._rows});
        this._card.child = scroll;
        scroll.connect('notify::vscrollbar-visible', () => this._card[scroll.vscrollbar_visible ? 'add_style_class_name' : 'remove_style_class_name']('maj-has-bar'));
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
        this._stale = false;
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
        this._count.text = error ? _('error') : badgeText(items.length);
        this._rows.destroy_all_children();
        this._stale = true;
        if (this._card.visible)
            this._build();
    }

    _build() {
        if (!this._stale)
            return;
        this._stale = false;
        if (this._error) {
            this._rows.add_child(updateRow('dialog-warning-symbolic', _('Could not check'), this._error, null));
            return;
        }
        this._shown = 0;
        this._more(false);
    }

    _more(animate) {
        if (this._stale || this._error || !this._items || this._shown >= this._items.length)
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
            if (open)
                this._build();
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
