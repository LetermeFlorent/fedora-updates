import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
Gio._promisify(Gio.Subprocess.prototype, 'wait_async');
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async', 'read_line_finish_utf8');

export const FEDORA = 'fedora';
export const FLATPAK = 'flatpak';
export const SOURCE_KEYS = {[FEDORA]: 'check-fedora', [FLATPAK]: 'check-flatpak'};

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const DNF_OK = [0, 100];
// pkexec: 126 = dialog dismissed, 127 = not authorized.
const PKEXEC_DISMISSED = 126;
const PKEXEC_DENIED = 127;
const NOT_AUTHORIZED = /not allowed|not authori[sz]ed|autoris/i;
// Same unit name as the old Settings panel, so two installs can never run at once.
const FEDORA_UNIT = 'updates-panel-fedora';

export class Cancelled extends Error {}

const clean = text => text.replace(ANSI, '');

export function lastLine(text) {
    return clean(text).split(/[\r\n]+/).map(l => l.trim()).filter(Boolean).at(-1) ?? '';
}

async function capture(argv) {
    const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    const [out, err] = await proc.communicate_utf8_async(null, null);
    return {status: proc.get_if_exited() ? proc.get_exit_status() : -1, out: out ?? '', err: err ?? ''};
}

const failure = (r, what) => new Error(lastLine(r.err) || lastLine(r.out) || `${what} : code de sortie ${r.status}`);

/** Fedora packages: [{name, arch, version, old, repo}] */
export async function checkFedora() {
    const r = await capture(['dnf5', 'check-upgrade', '--json']);
    if (!DNF_OK.includes(r.status))
        throw failure(r, 'dnf5');
    const data = JSON.parse(r.out.trim() || '{}');
    const byKey = new Map();
    for (const p of [...data.upgrades ?? [], ...data.obsoleting_packages ?? []])
        byKey.set(`${p.name}.${p.arch}`, {name: p.name, arch: p.arch, version: p.evr, repo: p.repository ?? '', old: ''});
    const items = [...byKey.values()];
    if (items.length) {
        // Non-zero when an obsoleting package is not installed yet: still read what we got.
        const q = await capture(['rpm', '-q', '--qf', '%{NAME}.%{ARCH}\\t%{EVR}\\n', ...byKey.keys()]);
        for (const line of q.out.split('\n')) {
            const [key, evr] = line.split('\t');
            if (evr && byKey.has(key))
                byKey.get(key).old = evr;
        }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
}

async function checkFlatpakIn(installation) {
    const r = await capture(['flatpak', 'remote-ls', '--updates', `--${installation}`,
        '--columns=application,branch,version,name']);
    if (r.status !== 0)
        throw failure(r, 'flatpak');
    const lines = r.out.split('\n').filter(l => l.trim());
    if (!lines.length)
        return [];
    const installed = new Map();
    const l = await capture(['flatpak', 'list', `--${installation}`, '--columns=application,branch,version,name']);
    for (const line of l.out.split('\n')) {
        const [id, branch, version, name] = line.split('\t');
        if (id)
            installed.set(`${id}//${branch}`, {version, name});
    }
    return lines.map(line => {
        const [id, branch = '', version = '', name = ''] = line.split('\t');
        const was = installed.get(`${id}//${branch}`);
        return {id, branch, version, old: was?.version ?? '', name: was?.name || name || id, installation};
    });
}

/** Flatpak refs from the system and user installations. */
export async function checkFlatpak() {
    const [system, user] = await Promise.all([checkFlatpakIn('system'), checkFlatpakIn('user')]);
    return [...system, ...user].sort((a, b) => a.name.localeCompare(b.name));
}

/** {required, packages} from `dnf5 needs-restarting`. Never throws. */
export async function rebootHint() {
    try {
        const r = await capture(['dnf5', 'needs-restarting', '--json']);
        const reboot = JSON.parse(r.out.trim() || '[]').find(e => e.type === 'reboot');
        return {required: Boolean(reboot?.reboot_required), packages: reboot?.packages ?? []};
    } catch {
        return {required: false, packages: []};
    }
}

/** Runs argv, hands every output line to onLine, resolves with the exit status. */
async function stream(argv, onLine) {
    const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
    const input = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe(), close_base_stream: true});
    let tail = '';
    for (;;) {
        const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, null);
        if (line === null)
            break;
        // dnf and flatpak redraw progress with \r: keep only the last state of the line.
        const text = clean(line).split('\r').map(s => s.trim()).filter(Boolean).at(-1);
        if (text) {
            tail = text;
            onLine(text);
        }
    }
    await proc.wait_async(null);
    return {status: proc.get_if_exited() ? proc.get_exit_status() : -1, tail};
}

const PROGRESS = /\[\s*(\d+)\s*\/\s*(\d+)\s*\]|^\S+\s+(\d+)\/(\d+)/;

function fraction(line) {
    const m = line.match(PROGRESS);
    if (!m)
        return null;
    const [done, total] = (m[1] ? [m[1], m[2]] : [m[3], m[4]]).map(Number);
    return total > 0 ? Math.min(done / total, 1) : null;
}

/**
 * Installs the given updates, step by step.
 * steps: {dnf: dnf5 arguments or null, dnfLabel, system: bool, user: bool}
 * report: {line(text), step(label, index, count), progress(fraction)}
 */
export async function install(steps, report) {
    const lang = GLib.getenv('LANG') || 'C.UTF-8';
    const plan = [];
    if (steps.dnf) {
        plan.push({label: steps.dnfLabel, argv: ['pkexec', '/usr/bin/systemd-run', '--quiet', '--wait', '--pipe',
            '--collect', `--setenv=LANG=${lang}`, `--unit=${FEDORA_UNIT}`,
            '/usr/bin/systemd-inhibit', '--what=shutdown:sleep', '--who=Mises à jour',
            '--why=Installation des mises à jour Fedora', '/usr/bin/dnf5', ...steps.dnf], pkexec: true, auth: true});
    }
    if (steps.system)
        plan.push({label: 'Applications Flatpak (système)', argv: ['flatpak', 'update', '-y', '--noninteractive', '--system'], auth: true});
    if (steps.user)
        plan.push({label: 'Applications Flatpak (utilisateur)', argv: ['flatpak', 'update', '-y', '--noninteractive', '--user']});

    for (const [i, s] of plan.entries()) {
        report.step(s.label, i, plan.length);
        report.progress(i / plan.length);
        const {status, tail} = await stream(s.argv, text => {
            report.line(text);
            const f = fraction(text);
            if (f !== null)
                report.progress((i + f) / plan.length);
        });
        if (s.pkexec && (status === PKEXEC_DISMISSED || status === PKEXEC_DENIED))
            throw new Cancelled('Authentification annulée');
        if (s.auth && status !== 0 && NOT_AUTHORIZED.test(tail))
            throw new Cancelled('Authentification annulée');
        if (status !== 0)
            throw new Error(`${s.label} : ${tail || `code de sortie ${status}`}`);
    }
    report.progress(1);
}
