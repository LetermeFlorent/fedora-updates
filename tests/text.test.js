import {badgeText, hasNew, installSteps, isFedora, updateKeys, versionText} from '../text.js';
import {exit} from 'system';

let failed = 0;
const eq = (got, want, name) => {
    if (got !== want) {
        failed++;
        print(`FAIL ${name}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`);
    }
};

eq(badgeText(5), '5', 'badge small');
eq(badgeText(999), '999', 'badge below k');
eq(badgeText(1000), '1k', 'badge k');
eq(badgeText(1250), '1.2k', 'badge k decimal');
eq(badgeText(15300), '15k', 'badge tens of k');
eq(badgeText(999999), '999k', 'badge top k');
eq(badgeText(1000000), '1M', 'badge M');
eq(badgeText(2500000), '2.5M', 'badge M decimal');
eq(versionText('1.0', '1.1'), '1.0 → 1.1', 'version change');
eq(versionText('1.1', '1.1'), '1.1', 'same version');
eq(versionText('', ''), '', 'unknown version');
const keys = updateKeys([{name: 'a', arch: 'x86_64', version: '2'}], [{installation: 'user', id: 'org.x', branch: 'stable', version: '3'}]);
eq(keys.join(','), 'rpm:a.x86_64:2,flatpak:user:org.x//stable:3', 'keys');
eq(hasNew(keys, keys), false, 'nothing new');
eq(hasNew(keys, [keys[0]]), true, 'one new');

const state = {fedora: [{name: 'kernel'}, {name: 'kernel-core'}, {name: 'bash'}], flatpak: [{installation: 'user'}]};
const js = v => JSON.stringify(v);
eq(js(installSteps(state).dnf), js(['upgrade', '-y']), 'all dnf');
eq(installSteps(state).user, true, 'all flatpak');
eq(js(installSteps(state, 'kernel').dnf), js(['upgrade', '-y', 'kernel', 'kernel-core']), 'kernel only');
eq(installSteps(state, 'kernel').user, false, 'kernel skips flatpak');
eq(installSteps(state, 'kernel').kernelOnly, true, 'kernel only flag');
eq(installSteps(state).kernelOnly, false, 'all not kernel only');
eq(js(installSteps(state, 'fedora').dnf), js(['--exclude=kernel,kernel-*', 'upgrade', '-y']), 'fedora excludes kernel');
eq(installSteps(state, 'flatpak').dnf, null, 'flatpak skips dnf');
eq(installSteps({fedora: [{name: 'kernel'}], flatpak: []}, 'fedora').dnf, null, 'fedora only kernel present');
eq(isFedora('fedora', null), true, 'fedora id');
eq(isFedora('ultramarine', 'fedora'), true, 'fedora like');
eq(isFedora('nobara', 'rhel centos fedora'), true, 'fedora in like list');
eq(isFedora('ubuntu', 'debian'), false, 'not fedora');
eq(isFedora('rhel', 'fedora-asahi'), false, 'like needs exact word');
eq(isFedora(null, null), false, 'no os-release');

print(failed ? `${failed} failed` : 'all passed');
exit(failed ? 1 : 0);
