const path = require('node:path');
const { fileURLToPath } = require('node:url');

const editorPath = path.resolve(__dirname, '../../index.html');

function isEditorUrl(url) {
    try {
        return path.resolve(fileURLToPath(url)) === editorPath;
    } catch {
        return false;
    }
}

function registerAudioPermissions(window) {
    const contents = window.webContents;
    const session = contents.session;
    const trusted = (sender, details, fallback) => sender === contents && details?.isMainFrame === true
        && isEditorUrl(details.requestingUrl ?? fallback);

    session.setPermissionCheckHandler((sender, permission, origin, details) => {
        if (!trusted(sender, details, origin)) return false;
        if (permission === 'speaker-selection') return true;
        return permission === 'media' && details.mediaType === 'audio';
    });

    session.setPermissionRequestHandler((sender, permission, callback, details) => {
        const audioOnly = details?.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio';
        callback(trusted(sender, details, sender?.getURL())
            && (permission === 'speaker-selection' || (permission === 'media' && audioOnly)));
    });
}

module.exports = { registerAudioPermissions };
