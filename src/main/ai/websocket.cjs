function createWebSocket(url, options) {
    const WebSocket = require('../../websocket.cjs');
    return new WebSocket(url, options);
}

module.exports = { createWebSocket };
