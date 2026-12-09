import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const FIRST_CHECK_S = 180;
const AUTO_TICK_S = 60;
const RESUME_CHECK_S = 20;
const SECONDS_PER_HOUR = 3600;

export class Scheduler {
    constructor(ext) {
        this._ext = ext;
        this._settings = ext.settings;
        this._settings.connectObject('changed::check-interval-hours', () => this.later(), this);
        this.schedule(FIRST_CHECK_S);
        this._lastHour = GLib.DateTime.new_now_local().get_hour();
        this._startAuto();
        this._sleepId = Gio.DBus.system.signal_subscribe('org.freedesktop.login1', 'org.freedesktop.login1.Manager',
            'PrepareForSleep', '/org/freedesktop/login1', null, Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _n, parameters) => {
                if (!parameters.deepUnpack()[0])
                    this._resumed();
            });
    }

    _startAuto() {
        if (this._autoId)
            GLib.Source.remove(this._autoId);
        this._autoId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, AUTO_TICK_S, () => this._autoTick());
    }

    _resumed() {
        if (this._destroyed)
            return;
        this._startAuto();
        this.schedule(RESUME_CHECK_S);
    }

    later() {
        this.schedule(this._settings.get_int('check-interval-hours') * SECONDS_PER_HOUR);
    }

    schedule(seconds) {
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._timerId = 0;
            this._ext.check();
            return GLib.SOURCE_REMOVE;
        });
    }

    _autoTick() {
        const hour = GLib.DateTime.new_now_local().get_hour();
        if (hour !== this._lastHour) {
            this._lastHour = hour;
            this._autoRun(hour).catch(e => console.error(e));
        }
        return GLib.SOURCE_CONTINUE;
    }

    async _autoRun(hour) {
        if (!this._settings.get_boolean('auto-update') || !this._settings.get_value('auto-update-hours').deepUnpack().includes(hour))
            return;
        await this._ext.check();
        if (!this._destroyed)
            await this._ext.install(null, {auto: hour});
    }

    destroy() {
        this._destroyed = true;
        if (this._timerId)
            GLib.Source.remove(this._timerId);
        this._timerId = 0;
        if (this._autoId)
            GLib.Source.remove(this._autoId);
        this._autoId = 0;
        if (this._sleepId)
            Gio.DBus.system.signal_unsubscribe(this._sleepId);
        this._sleepId = 0;
        this._settings.disconnectObject(this);
    }
}
