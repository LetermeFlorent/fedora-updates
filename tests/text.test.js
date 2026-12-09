import {badgeText, hasNew, toggleSubtitle, updateKeys, versionText} from '../text.js';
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
eq(versionText('', ''), 'Nouvelle version', 'unknown version');
const keys = updateKeys([{name: 'a', arch: 'x86_64', version: '2'}], [{installation: 'user', id: 'org.x', branch: 'stable', version: '3'}]);
eq(keys.join(','), 'rpm:a.x86_64:2,flatpak:user:org.x//stable:3', 'keys');
eq(hasNew(keys, keys), false, 'nothing new');
eq(hasNew(keys, [keys[0]]), true, 'one new');
eq(toggleSubtitle({install: {fraction: 0.426}, checking: false, count: 3, errors: 0}), 'Installation 43 %', 'installing');
eq(toggleSubtitle({checking: true, count: 0, errors: 0}), 'Recherche…', 'checking');
eq(toggleSubtitle({checking: false, count: 1, errors: 0}), '1 disponible', 'one');
eq(toggleSubtitle({checking: false, count: 0, errors: 1}), 'Vérification incomplète', 'errors');
eq(toggleSubtitle({checking: false, count: 0, errors: 0}), 'À jour', 'up to date');

print(failed ? `${failed} failed` : 'all passed');
exit(failed ? 1 : 0);
