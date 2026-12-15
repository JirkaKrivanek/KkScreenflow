const defaultProjectLanguages = Object.freeze(['en', 'cs']);
const projectLanguageCodes = Object.freeze((
    'af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ' +
    'ka kk km kn ko ky lo lt lv mk ml mn mr ms mt my nb ne nl nn pa pl ps pt ro ru si sk sl so sq sr sv sw ' +
    'ta te th tr uk ur uz vi yue zh zu'
).split(' '));
const projectLanguageSet = new Set(projectLanguageCodes);

function isProjectLanguageList(value) {
    if (!Array.isArray(value) || !value.length || value.length > projectLanguageSet.size) return false;
    const codes = new Set(value);
    return codes.size === value.length && [...codes].every((code) => projectLanguageSet.has(code));
}

function readProjectLanguages(value) {
    const stored = Array.isArray(value) ? [...new Set(value.filter((code) => projectLanguageSet.has(code)))] : [];
    return stored.length ? stored : [...defaultProjectLanguages];
}

module.exports = { defaultProjectLanguages, projectLanguageCodes, isProjectLanguageList, readProjectLanguages };
