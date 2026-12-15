const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function createSettings(directory) {
    return {
        read(key) {
            try {
                return JSON.parse(fs.readFileSync(path.join(directory, `${key}.json`), 'utf8'));
            } catch (error) {
                if (error.code !== 'ENOENT') console.warn(`Could not read setting ${key}:`, error.message);
                return undefined;
            }
        },

        write(key, value) {
            fs.mkdirSync(directory, { recursive: true });
            const temporary = path.join(directory, `${key}.${randomUUID()}.tmp`);
            try {
                fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
                fs.renameSync(temporary, path.join(directory, `${key}.json`));
            } finally {
                fs.rmSync(temporary, { force: true });
            }
        },
    };
}

module.exports = { createSettings };
