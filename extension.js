import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Cancelled, FEDORA, FLATPAK, SOURCE_KEYS, checkFedora, checkFlatpak, install, rebootHint} from './backend.js';
import {UpdatesIndicator} from './indicator.js';
import {ICON, askReboot} from './popup.js';
import {Scheduler} from './scheduler.js';
import {hasNew, installSteps, isFedora, updateKeys} from './text.js';

const {gettext: _, ngettext} = Extension.defineTranslationFunctions(import.meta.url);

const FRESH_US = 5 * 60 * GLib.USEC_PER_SEC;

export default class UpdatesExtension extends Extension {
    enable() {
        if (!isFedora(GLib.get_os_info('ID'), GLib.get_os_info('ID_LIKE')) || !GLib.find_program_in_path('dnf5')) {
            this._notify(this.metadata.name, _('This extension only works on Fedora with dnf5.'));
            return;
        }
        this._settings = this.getSettings();
        this._state = {
            fedora: [], flatpak: [], errors: {},
            checking: false, checkedAt: null,
            install: null, failure: null,
            reboot: {required: false, packages: []},
        };
        this._generation = 0;
        this._rebootDue = true;
        this._indicator = new UpdatesIndicator(this);

        this._settings.connectObject(
            'changed::show-update-count', () => this._render(),
            `changed::${SOURCE_KEYS[FEDORA]}`, () => this._sourceChanged(),
            `changed::${SOURCE_KEYS[FLATPAK]}`, () => this._sourceChanged(),
            this);
        Main.sessionMode.connectObject('updated', () => this._render(), this);
        this._render();
        this._scheduler = new Scheduler(this);
    }

    _sourceChanged() {
        if (this._checking)
            this._recheck = true;
        else
            this.check();
    }

    disable() {
        // unlock-dialog: an install or a scheduled auto-update can be running when the screen locks.
        // Staying enabled keeps its process tracked; every widget is hidden while locked.
        this._source?.disconnectObject(this);
        this._source?.destroy();
        this._source = null;
        if (!this._state)
            return;
        this._generation++;
        this._scheduler.destroy();
        this._scheduler = null;
        this._autoHour = null;
        this._recheck = false;
        if (this._renderLater)
            global.compositor.get_laters().remove(this._renderLater);
        this._renderLater = 0;
        this._settings.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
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

    get autoHour() {
        return this._autoHour ?? null;
    }

    _render() {
        this._indicator?.sync();
    }

    check({keepFailure = false} = {}) {
        if (!this._state || this._state.install)
            return Promise.resolve();
        if (!this._checking) {
            this._checking = this._checkLoop(keepFailure).finally(() => {
                this._checking = null;
            });
        }
        return this._checking;
    }

    checkIfStale() {
        const {checkedAt, errors} = this._state ?? {};
        if (checkedAt && !Object.keys(errors).length && GLib.DateTime.new_now_local().difference(checkedAt) < FRESH_US)
            return Promise.resolve();
        return this.check();
    }

    async _checkLoop(keepFailure) {
        await this._check(keepFailure);
        while (this._recheck && this._state) {
            this._recheck = false;
            await this._check(keepFailure);
        }
    }

    async _check(keepFailure) {
        const state = this._state;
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
        const hint = this._rebootDue;
        this._rebootDue = false;
        let result;
        try {
            result = await Promise.all([run(FEDORA, checkFedora), run(FLATPAK, checkFlatpak), hint ? rebootHint() : state.reboot]);
        } catch (e) {
            console.error(e);
            this._rebootDue ||= hint;
        }
        if (generation !== this._generation)
            return;
        const [fedora, flatpak, reboot] = result ?? [[], [], state.reboot];
        Object.assign(state, {fedora, flatpak, errors, reboot, checking: false, checkedAt: GLib.DateTime.new_now_local()});
        if (!keepFailure && !Object.keys(errors).length)
            state.failure = null;
        for (const [key, message] of Object.entries(errors))
            console.warn(`[mises-a-jour] ${key} check failed: ${message}`);
        this._announce();
        this._scheduler.later();
        this._render();
    }

    async install(only = null, {auto = null} = {}) {
        const state = this._state;
        if (!state || state.checking || state.install || !this.count)
            return;
        const steps = installSteps(state, only);
        if (auto !== null && (!this._settings.get_boolean('auto-update-admin') || Main.sessionMode.isLocked))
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
                    if (generation !== this._generation)
                        return;
                    this._indicator?.installLine();
                    this._progress({line: text});
                },
                step: (label, step, count) => generation === this._generation && this._progress({label, step, steps: count}),
                progress: fraction => generation === this._generation && this._progress({fraction}),
            });
            ok = true;
        } catch (e) {
            cancelled = e instanceof Cancelled;
            if (generation === this._generation && !cancelled)
                state.failure = e.message;
        }
        if (generation !== this._generation)
            return;
        this._autoHour = null;
        this._indicator?.installEnded(cancelled);
        state.install = null;
        this._rebootDue = true;
        this._render();
        await this.check({keepFailure: true});
        if (ok && this._state) {
            const reboot = this._state.reboot.required;
            this._notify(_('Updates installed'), reboot
                ? _('Restart the computer to finish.')
                : _('No restart needed.'), reboot);
        }
    }

    _progress(change) {
        if (!this._state?.install)
            return;
        Object.assign(this._state.install, change);
        this._renderLater ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._renderLater = 0;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
    }

    _announce() {
        const {fedora, flatpak, errors} = this._state;
        if (Object.keys(errors).length)
            return;
        const keys = updateKeys(fedora, flatpak);
        if (this._settings.get_boolean('notify-updates') && hasNew(keys, this._settings.get_strv('notified-updates'))) {
            const updates = n => ngettext('%d update', '%d updates', n).format(n);
            let body = _('Fedora: %s, Flatpak: %s.').format(updates(fedora.length), updates(flatpak.length));
            if (!flatpak.length)
                body = _('Fedora: %s.').format(updates(fedora.length));
            else if (!fedora.length)
                body = _('Flatpak: %s.').format(updates(flatpak.length));
            this._notify(_('Updates available'), body);
        }
        this._settings.set_strv('notified-updates', keys);
    }

    _notify(title, body, reboot = false) {
        if (!this._source) {
            this._source = new MessageTray.Source({title: _('Updates'), iconName: ICON});
            this._source.connectObject('destroy', () => {
                this._source = null;
            }, this);
            Main.messageTray.add(this._source);
        }
        const notification = new MessageTray.Notification({source: this._source, title, body});
        notification.connectObject('activated', () => this._indicator?.openPopup(), this);
        if (reboot)
            notification.addAction(_('Restart'), askReboot);
        this._source.addNotification(notification);
    }
}
