const invalidCharacters = /[<>:"/\\|?*\u0000-\u001f\u007f]+/gu;
const windowsReserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])$/iu;

function displayName(value) {
    return typeof value === 'string' ? value.normalize('NFC').trim() : '';
}

function projectFolderName(value) {
    const name = displayName(value).replace(invalidCharacters, '-').replace(/[. ]+$/u, '');
    if (!name || /^[-.]+$/u.test(name)) return '';

    const safeName = windowsReserved.test(name.split('.')[0].trimEnd()) ? `_${name}` : name;
    const encoder = new TextEncoder();
    let result = '';
    let bytes = 0;
    for (const character of safeName) {
        bytes += encoder.encode(character).byteLength;
        if (bytes > 240) break;
        result += character;
    }
    return result.replace(/[. ]+$/u, '');
}

module.exports = { displayName, projectFolderName };
