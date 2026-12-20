const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');

const pluginId = 'com.kkscreenflow.resolve';
const source = path.resolve(__dirname, '../../../src');

function resolvePluginsRoot() {
    if (process.platform === 'darwin') {
        return '/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins';
    }
    if (process.platform === 'win32' && path.isAbsolute(process.env.ProgramData ?? '')) {
        return path.join(process.env.ProgramData, 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Workflow Integration Plugins');
    }
    throw new Error('Nasazení vyžaduje macOS nebo Windows s nastavenou cestou ProgramData.');
}

function stagingRoot(directory) {
    const root = fs.realpathSync(directory);
    const relative = path.relative(fs.realpathSync(os.tmpdir()), root);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error('Pro --stage vytvoř samostatný adresář uvnitř systémového adresáře pro dočasné soubory.');
    }
    return root;
}

function includeFile(file) {
    return path.basename(file) !== '.DS_Store';
}

function snapshot(root) {
    const contents = new Map();

    function visit(relative) {
        const absolute = path.join(root, relative);
        const stat = fs.lstatSync(absolute);
        if (stat.isDirectory()) {
            contents.set(relative, null);
            for (const name of fs.readdirSync(absolute).filter(includeFile)) {
                visit(path.join(relative, name));
            }
        } else if (stat.isFile() && relative) {
            contents.set(relative, createHash('sha256').update(fs.readFileSync(absolute)).digest('hex'));
        } else {
            throw new Error(`Očekávám běžný soubor nebo adresář: ${absolute}`);
        }
    }

    visit('');
    return contents;
}

function readPluginId(directory) {
    const manifest = fs.readFileSync(path.join(directory, 'manifest.xml'), 'utf8');
    return manifest.match(/<Plugin>\s*<Id>\s*([^<>]+?)\s*<\/Id>/)?.[1];
}

function verifySource(files) {
    const required = ['manifest.xml', 'package.json', 'main.js', 'preload.cjs', 'index.html', 'audio-worklet.js'];
    const generated = ['renderer.js', 'renderer.css', 'frame-index.cjs', 'websocket.cjs', 'higgsfield-deps.cjs', 'THIRD_PARTY_NOTICES.txt'];
    for (const name of [...required, ...generated]) {
        if (typeof files.get(name) !== 'string') throw new Error(`V src chybí soubor ${name}.`);
    }

    const manifest = fs.readFileSync(path.join(source, 'manifest.xml'), 'utf8');
    const metadata = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
    if (readPluginId(source) !== pluginId || !/<FilePath>\s*main\.js\s*<\/FilePath>/.test(manifest) || metadata.main !== 'main.js') {
        throw new Error('Manifest a package.json musí odkazovat na main.js a manifest musí mít ID tohoto pluginu.');
    }
    const manifestVersion = manifest.match(/<Version>\s*([^<>]+?)\s*<\/Version>/u)?.[1];
    if (!manifestVersion || manifestVersion !== metadata.version) {
        throw new Error('Verze v manifest.xml a package.json musí souhlasit.');
    }

    for (const [file, hash] of files) {
        if (!hash || !/\.(?:[cm]?js)$/i.test(file)) continue;
        const check = spawnSync(process.execPath, ['--check', path.join(source, file)], { stdio: 'inherit' });
        if (check.error) throw check.error;
        if (check.status !== 0) throw new Error(`Kontrola syntaxe selhala: ${file}`);
    }
}

function publish(root, destination, expected) {
    fs.mkdirSync(root, { recursive: true });
    const work = path.join(root, `.${pluginId}.publishing`);
    const pending = path.join(work, 'pending');
    const previous = path.join(work, 'previous');
    try {
        fs.mkdirSync(work);
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        throw new Error(`Probíhá nebo bylo přerušeno jiné nasazení. Zkontroluj ${work}.`);
    }

    let keepBackup = false;
    try {
        fs.cpSync(source, pending, { recursive: true, filter: includeFile });
        if (!isDeepStrictEqual(snapshot(pending), expected)) {
            throw new Error('Kopie se liší od zkontrolovaného zdroje. Spusť nasazení znovu.');
        }

        const installed = fs.lstatSync(destination, { throwIfNoEntry: false });
        if (installed && (!installed.isDirectory() || readPluginId(destination) !== pluginId)) {
            throw new Error(`Cíl neobsahuje instalaci tohoto pluginu: ${destination}`);
        }
        if (installed) fs.renameSync(destination, previous);
        try {
            fs.renameSync(pending, destination);
        } catch (error) {
            if (installed) {
                keepBackup = true;
                fs.renameSync(previous, destination);
                keepBackup = false;
            }
            throw error;
        }
    } finally {
        if (keepBackup) {
            console.error(`Předchozí kopie je zachována v ${previous}.`);
        } else {
            fs.rmSync(work, { recursive: true, force: true });
        }
    }
}

try {
    const [mode = '--dry-run', directory, ...extra] = process.argv.slice(2);
    if (extra.length || (mode === '--stage' ? !directory : directory || !['--dry-run', '--install'].includes(mode))) {
        throw new Error('Použití: node publish.cjs [--dry-run | --stage <dočasný adresář> | --install]');
    }

    const root = mode === '--stage' ? stagingRoot(directory) : resolvePluginsRoot();
    const destination = path.join(root, pluginId);
    const files = snapshot(source);
    verifySource(files);
    console.log(`Zdroj: ${source}`);
    console.log(`Cíl: ${destination}`);

    if (mode === '--dry-run') {
        console.log('Kontrola proběhla bez zápisu.');
    } else {
        publish(root, destination, files);
        console.log('Ověřená kopie pluginu je na cílové cestě.');
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
