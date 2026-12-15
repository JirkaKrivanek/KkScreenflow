function fittedSize(saved, area) {
    const width = Number.isInteger(saved?.width) && saved.width > 0 ? saved.width : 1060;
    const height = Number.isInteger(saved?.height) && saved.height > 0 ? saved.height : 720;
    return { width: Math.min(width, area.width), height: Math.min(height, area.height) };
}

function initialWindowBounds(saved, displays, primaryDisplay) {
    if (Number.isInteger(saved?.x) && Number.isInteger(saved?.y)) {
        for (const { workArea: area } of displays) {
            const size = fittedSize(saved, area);
            const visibleWidth = Math.min(saved.x + size.width, area.x + area.width) - Math.max(saved.x, area.x);
            const titleHeight = Math.min(32, size.height, area.height);
            if (visibleWidth >= Math.min(64, size.width, area.width)
                && saved.y >= area.y && saved.y + titleHeight <= area.y + area.height) {
                return { x: saved.x, y: saved.y, ...size };
            }
        }
    }

    const area = primaryDisplay.workArea;
    const { width, height } = fittedSize(saved, area);
    return {
        x: area.x + Math.round((area.width - width) / 2),
        y: area.y + Math.round((area.height - height) / 2),
        width,
        height,
    };
}

function rememberWindowState(window, settings, platform = process.platform) {
    const macOS = platform === 'darwin';
    let timer;
    let closing = false;
    let lastSaved = settings.read('window-position');
    let windowed = desktopBounds();

    function desktopBounds() {
        // macOS Fill and Zoom can differ from the normal bounds returned by Electron.
        if (!macOS && window.isMaximized()) return { ...window.getNormalBounds(), maximized: true };
        return window.getBounds();
    }

    function captureWindowedBounds() {
        // AppKit briefly disables resizing during native fullscreen transitions.
        if (!window.isFullScreen() && !window.isMinimized() && (!macOS || window.isResizable())) {
            windowed = desktopBounds();
        }
    }

    function save() {
        clearTimeout(timer);
        if (closing || window.isDestroyed()) return;
        captureWindowedBounds();
        const state = window.isFullScreen() ? { ...windowed, fullscreen: true } : windowed;
        if (isDeepStrictEqual(lastSaved, state)) return;
        try {
            settings.write('window-position', state);
            lastSaved = state;
        } catch (error) {
            console.warn('Could not save window state:', error.message);
        }
    }

    function scheduleSave() {
        if (closing) return;
        captureWindowedBounds();
        clearTimeout(timer);
        timer = setTimeout(save, 180);
    }

    window.on('move', scheduleSave);
    window.on('resize', scheduleSave);
    window.on('maximize', scheduleSave);
    window.on('unmaximize', scheduleSave);
    window.on('enter-full-screen', save);
    window.on('leave-full-screen', save);
    window.on('blur', save);
    window.on('close', () => {
        save();
        closing = true;
    });
    window.once('closed', () => clearTimeout(timer));
}

module.exports = { initialWindowBounds, rememberWindowState };
const { isDeepStrictEqual } = require('node:util');

