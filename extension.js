import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Cancelled, FEDORA, FLATPAK, SOURCE_KEYS, checkFedora, checkFlatpak, install, rebootHint} from './backend.js';
import {UpdatesIndicator} from './indicator.js';
import {ICON} from './popup.js';
import {hasNew, installSteps, plural, updateKeys} from './text.js';

const FIRST_CHECK_S = 180;
const SECONDS_PER_HOUR = 3600;

export default class UpdatesExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._state = {
            fedora: [], flatpak: [], errors: {},
            checking: false, checkedAt: null,
            install: null, failure: null,
            reboot: {required: false, packages: []},
        };
        this._generation = 0;
        this._indicator = new UpdatesIndicator(this);

        this._settings.connectObject(
            'changed::check-interval-hours', () => this._schedule(this._interval()),
            'changed::show-update-count', () => this._render(),
            `changed::${SOURCE_KEYS[FEDORA]}`, () => this.check(),
            `changed::${SOURCE_KEYS[FLATPAK]}`, () => this.check(),
            this);
        Main.sessionMode.connectObject('updated', () => this._render(), this);
        this._render();
        this._schedule(FIRST_CHECK_S);
        this._scheduleAuto();
    }

    disable() {
        this._generation++;
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._timerId = 0;
        if (this._autoId)
            GLib.Source.remove(this._autoId);
        this._autoId = 0;
        this._settings.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        this._source?.destroy();
        this._source = null;
        this._indicator.destroy();
        this._indicator = null;
        this._settings = null;
        this._state = null;
    }

    get state() {
        return this._state;
    }

    get settings() {
        return this._settings;
    }

    get count() {
        return this._state.fedora.length + this._state.flatpak.length;
    }

    _interval() {
        return this._settings.get_int('check-interval-hours') * SECONDS_PER_HOUR;
    }

    _schedule(seconds) {
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._timerId = 0;
            this.check();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scheduleAuto() {
        const now = GLib.DateTime.new_now_local();
        const wait = SECONDS_PER_HOUR - now.get_minute() * 60 - now.get_second() + 5;
        this._autoId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, wait, () => {
            this._autoId = 0;
            this._autoRun();
            this._scheduleAuto();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _autoRun() {
        const hour = GLib.DateTime.new_now_local().get_hour();
        if (!this._settings.get_boolean('auto-update') || !this._settings.get_value('auto-update-hours').deepUnpack().includes(hour))
            return;
        await this.check();
        await this.install(null, {auto: hour});
    }

    get autoHour() {
        return this._autoHour ?? null;
    }

    _render() {
        this._indicator?.sync();
    }

    async check() {
        const state = this._state;
        if (!state || state.checking || state.install)
            return;
        const generation = this._generation;
        state.checking = true;
        this._render();
        const errors = {};
        const run = async (key, fn) => {
            if (!this._settings.get_boolean(SOURCE_KEYS[key]))
                return [];
            try {
                return await fn();
            } catch (e) {
                errors[key] = e.message;
                return [];
            }
        };
        const [fedora, flatpak, reboot] = await Promise.all([
            run(FEDORA, checkFedora), run(FLATPAK, checkFlatpak), rebootHint(),
        ]);
        if (generation !== this._generation)
            return;
        Object.assign(state, {fedora, flatpak, errors, reboot, checking: false, checkedAt: GLib.DateTime.new_now_local()});
        for (const [key, message] of Object.entries(errors))
            console.warn(`[mises-a-jour] ${key} check failed: ${message}`);
        this._announce();
        this._schedule(this._interval());
        this._render();
    }

    async install(only = null, {auto = null} = {}) {
        const state = this._state;
        if (!state || state.checking || state.install || !this.count)
            return;
        const steps = installSteps(state, only);
        if (auto !== null && !this._settings.get_boolean('auto-update-admin'))
            Object.assign(steps, {dnf: null, system: false});
        if (!steps.dnf && !steps.system && !steps.user)
            return;
        this._autoHour = auto;
        const generation = this._generation;
        state.install = {label: '', step: 0, steps: 1, fraction: 0, line: ''};
        state.failure = null;
        this._render();
        let ok = false;
        let cancelled = false;
        this._indicator?.installStarted(Boolean(steps.dnf) || steps.system);
        try {
            await install(steps, {
                line: text => {
                    this._indicator?.installLine();
                    this._progress({line: text});
                },
                step: (label, step, count) => this._progress({label, step, steps: count}),
                progress: fraction => this._progress({fraction}),
            });
            ok = true;
        } catch (e) {
            cancelled = e instanceof Cancelled;
            if (generation === this._generation && !cancelled)
                state.failure = e.message;
        }
        this._autoHour = null;
        this._indicator?.installEnded(cancelled);
        if (generation !== this._generation)
            return;
        state.install = null;
        this._render();
        await this.check();
        if (ok && this._state) {
            this._notify('Mises à jour installées', this._state.reboot.required
                ? 'Redémarrez l\'ordinateur pour terminer.'
                : 'Pas besoin de redémarrer.');
        }
    }

    _progress(change) {
        if (!this._state?.install)
            return;
        Object.assign(this._state.install, change);
        this._render();
    }

    _announce() {
        const {fedora, flatpak, errors} = this._state;
        if (Object.keys(errors).length)
            return;
        const keys = updateKeys(fedora, flatpak);
        if (this._settings.get_boolean('notify-updates') && hasNew(keys, this._settings.get_strv('notified-updates'))) {
            this._notify('Mises à jour disponibles',
                `Fedora : ${plural(fedora.length, 'mise à jour', 'mises à jour')}, ` +
                `Flatpak : ${plural(flatpak.length, 'mise à jour', 'mises à jour')}.`);
        }
        this._settings.set_strv('notified-updates', keys);
    }

    _notify(title, body) {
        if (!this._source) {
            this._source = new MessageTray.Source({title: 'Mises à jour', iconName: ICON});
            this._source.connect('destroy', () => {
                this._source = null;
            });
            Main.messageTray.add(this._source);
        }
        const notification = new MessageTray.Notification({source: this._source, title, body});
        notification.connect('activated', () => this._indicator?.openPopup());
        this._source.addNotification(notification);
    }
}
