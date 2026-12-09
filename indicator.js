import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {ICON, UpdatesPopup} from './popup.js';
import {badgeText} from './text.js';

const {gettext: _} = Extension.defineTranslationFunctions(import.meta.url);

export class UpdatesIndicator {
    constructor(ext) {
        this._ext = ext;
        this._popup = new UpdatesPopup(ext);
        const quickSettings = Main.panel.statusArea.quickSettings;

        this.actor = new QuickSettings.SystemIndicator();
        this.actor.reactive = true;
        this.actor.add_style_class_name('maj-indicator');
        this._icon = this.actor._addIndicator();
        this._icon.icon_name = ICON;
        this._count = new St.Label({style_class: 'maj-panel-count', y_align: Clutter.ActorAlign.CENTER});
        this.actor.add_child(this._count);
        quickSettings.addExternalIndicator(this.actor);

        this._button = this._buildButton();
        this._placeButton(quickSettings);

        this.actor.connectObject(
            'button-press-event', () => this._iconPressed(),
            'touch-event', (_a, event) => event.type() === Clutter.EventType.TOUCH_BEGIN ? this._iconPressed() : Clutter.EVENT_PROPAGATE,
            this);
    }

    _iconPressed() {
        if (!this._icon.visible)
            return Clutter.EVENT_PROPAGATE;
        this.openPopup();
        return Clutter.EVENT_STOP;
    }

    _placeButton(quickSettings) {
        const row = quickSettings._system?._systemItem?.child;
        if (!row) {
            quickSettings._indicators.connectObject('child-added', () => {
                if (!quickSettings._system?._systemItem)
                    return;
                quickSettings._indicators.disconnectObject(this);
                this._placeButton(quickSettings);
            }, this);
            return;
        }
        const first = row.get_children().find(c => c.has_style_class_name?.('icon-button'));
        if (first)
            row.insert_child_below(this._button, first);
        else
            row.add_child(this._button);
    }

    _buildButton() {
        const button = new St.Button({style_class: 'icon-button maj-qs-button', can_focus: true, accessible_name: _('Updates')});
        button.child = new St.Icon({icon_name: ICON});
        button.connect('clicked', () => this.openPopup());
        this._badge = new St.Label({style_class: 'maj-qs-badge', x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.START, visible: false});
        this._badge.set_translation(12, -7, 0);
        const slot = new St.Widget({layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        slot.add_child(button);
        slot.add_child(this._badge);
        return slot;
    }

    installStarted(needsAuth) {
        this._hidden = false;
        Main.layoutManager.modalDialogGroup.connectObject('child-added', (_g, dialog) => {
            this._noteAuto(dialog);
            this._hideForAuth();
        }, this);
        if (needsAuth)
            this._hideForAuth();
    }

    _noteAuto(dialog) {
        const hour = this._ext.autoHour;
        if (hour === null || dialog === this._popup.actor)
            return;
        this._noteIds ??= new Set();
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._noteIds.delete(id);
            if (dialog.contentLayout && !dialog.contentLayout.get_first_child()?.has_style_class_name?.('maj-auth-note'))
                this._addNote(dialog, hour);
            return GLib.SOURCE_REMOVE;
        });
        this._noteIds.add(id);
    }

    _addNote(dialog, hour) {
        const note = new St.Label({style_class: 'maj-auth-note', text: _('Automatic update at %d:00').format(hour)});
        note.clutter_text.line_wrap = true;
        dialog.contentLayout.insert_child_at_index(note, 0);
    }

    _hideForAuth() {
        if (!this._popup.isOpen)
            return;
        this._popup.close();
        this._hidden = true;
    }

    installLine() {
        if (!this._hidden || Main.sessionMode.isLocked)
            return;
        const dialogs = Main.layoutManager.modalDialogGroup.get_children();
        if (!dialogs.some(d => d !== this._popup.actor && d.visible)) {
            this._hidden = false;
            this._popup.open();
        }
    }

    installEnded(cancelled) {
        Main.layoutManager.modalDialogGroup.disconnectObject(this);
        if (this._hidden && !cancelled && !Main.sessionMode.isLocked)
            this._popup.open();
        this._hidden = false;
    }

    openPopup() {
        Main.panel.closeQuickSettings();
        Main.overview.hide();
        this._popup.openSoon();
        this._ext.checkIfStale();
    }

    sync() {
        const ext = this._ext;
        const count = ext.count;
        const busy = count > 0 || Boolean(ext.state.install);
        const show = busy && !Main.sessionMode.isLocked;
        if (Main.sessionMode.isLocked && this._popup.isOpen)
            this._popup.close();
        if (show && !this._icon.visible) {
            this.actor.opacity = 0;
            this._icon.set_pivot_point(0.5, 0.5);
            this._icon.set_scale(0.4, 0.4);
            this._icon.ease({scale_x: 1, scale_y: 1, duration: 360, mode: Clutter.AnimationMode.EASE_OUT_BACK});
            this.actor.ease({opacity: 255, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        this._icon.visible = show;
        const text = badgeText(count);
        this._count.text = text;
        this._count.visible = show && count > 0 && ext.settings.get_boolean('show-update-count');
        if (count > 0 && (!this._badge.visible || text !== this._badge.text)) {
            this._badge.set_pivot_point(0.5, 0.5);
            this._badge.remove_all_transitions();
            const from = this._badge.visible ? 1.35 : 0;
            this._badge.set_scale(from, from);
            this._badge.ease({scale_x: 1, scale_y: 1, duration: 320, mode: Clutter.AnimationMode.EASE_OUT_BACK});
        }
        this._badge.text = text;
        this._badge.visible = count > 0;
        this._button.visible = !Main.sessionMode.isLocked;
        if (Main.sessionMode.isLocked && this._popup.isOpen) {
            this._popup.close();
            this._hidden = false;
        }
        this._popup.sync();
    }

    destroy() {
        this._noteIds?.forEach(id => GLib.Source.remove(id));
        this._noteIds = null;
        Main.layoutManager.modalDialogGroup.disconnectObject(this);
        Main.panel.statusArea.quickSettings._indicators.disconnectObject(this);
        this._popup.destroy();
        this._button.destroy();
        this.actor.destroy();
    }
}
