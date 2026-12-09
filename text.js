export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

const shorten = (n, unit, suffix) => {
    const v = n / unit;
    return `${v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v)}${suffix}`;
};

export const badgeText = n => (n >= 1e6 ? shorten(n, 1e6, 'M') : n >= 1e3 ? shorten(n, 1e3, 'k') : String(n));

export const versionText = (old, version) => (old && version && old !== version ? `${old} → ${version}` : version || 'Nouvelle version');

export function updateKeys(packages, apps) {
    return [
        ...packages.map(p => `rpm:${p.name}.${p.arch}:${p.version}`),
        ...apps.map(a => `flatpak:${a.installation}:${a.id}//${a.branch}:${a.version}`),
    ];
}

export function hasNew(keys, known) {
    const seen = new Set(known);
    return keys.some(key => !seen.has(key));
}

export const isKernel = name => /^kernel(-|$)/.test(name);

export function installSteps({fedora, flatpak}, only = null) {
    const kernel = fedora.filter(p => isKernel(p.name)).map(p => p.name);
    const others = fedora.length - kernel.length;
    let dnf = null;
    let dnfLabel = 'Paquets système Fedora';
    if (!only && fedora.length) {
        dnf = ['upgrade', '-y'];
    } else if (only === 'kernel' && kernel.length) {
        dnf = ['upgrade', '-y', ...kernel];
        dnfLabel = 'Noyau Linux';
    } else if (only === 'fedora' && others) {
        dnf = ['--exclude=kernel,kernel-*', 'upgrade', '-y'];
    }
    const apps = !only || only === 'flatpak';
    return {
        dnf, dnfLabel,
        system: apps && flatpak.some(a => a.installation === 'system'),
        user: apps && flatpak.some(a => a.installation === 'user'),
    };
}
