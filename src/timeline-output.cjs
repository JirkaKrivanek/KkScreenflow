const outputModes = ['separate', 'multitrack', 'audio-only'];

function outputNames(base, languages, mode) {
    const names = languages.map((language) => `${base} – ${language.toUpperCase()}`);
    if (mode === 'multitrack') return [base];
    if (mode === 'audio-only') return [base, ...names.slice(1).map((name) => `${name} – Audio`)];
    return names.length === 1 ? [base] : names;
}

module.exports = { outputModes, outputNames };
