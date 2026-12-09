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

export function toggleSubtitle({checking, install, count, errors}) {
    if (install)
        return `Installation ${Math.round(install.fraction * 100)} %`;
    if (checking)
        return 'Recherche…';
    if (count)
        return plural(count, 'disponible', 'disponibles');
    if (errors)
        return 'Vérification incomplète';
    return 'À jour';
}
