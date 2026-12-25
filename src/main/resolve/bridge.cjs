const { existsSync } = require('node:fs');
const path = require('node:path');

const pluginId = 'com.kkscreenflow.resolve';
const moduleName = 'WorkflowIntegration.node';

function findModule() {
    const pluginCopy = path.join(__dirname, '../..', moduleName);
    const resolveRoot = process.platform === 'darwin'
        ? '/Library/Application Support/Blackmagic Design/DaVinci Resolve'
        : process.platform === 'win32' && path.isAbsolute(process.env.ProgramData ?? '')
            ? path.join(process.env.ProgramData, 'Blackmagic Design', 'DaVinci Resolve', 'Support')
            : null;
    const example = resolveRoot && path.join(resolveRoot, 'Developer', 'Workflow Integrations', 'Examples', 'SamplePlugin', moduleName);
    return [pluginCopy, example].find((filename) => filename && existsSync(filename));
}

class ResolveError extends Error {
    constructor(code, details = []) {
        super(code);
        this.code = code;
        this.details = details;
    }
}

function createResolveBridge() {
    let nativeModule;
    let initialized = false;
    let connection;

    async function connect() {
        const filename = findModule();
        if (!filename) throw new ResolveError('bridge-missing');
        try {
            nativeModule ??= require(filename);
            if (!initialized) initialized = await nativeModule.InitializePromise(pluginId);
            if (initialized) {
                nativeModule.SetAPITimeout(10);
                const resolve = await nativeModule.GetResolvePromise();
                if (resolve) return resolve;
            }
        } catch (error) {
            console.warn('Workflow Integration connection failed:', error.message);
        }
        throw new ResolveError('resolve-unavailable');
    }

    return {
        async getResolve() {
            connection ??= connect();
            try {
                return await connection;
            } catch (error) {
                connection = undefined;
                throw error;
            }
        },
        close() {
            if (initialized) nativeModule.CleanUp();
        },
    };
}

module.exports = { createResolveBridge, ResolveError };
