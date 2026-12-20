import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { compile } from 'svelte/compiler';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = 'src/renderer.js';
const frameIndexOutput = 'src/frame-index.cjs';
const webSocketOutput = 'src/websocket.cjs';
const higgsfieldOutput = 'src/higgsfield-deps.cjs';
const videoWorkerOutput = 'video-worker.js';
const { version } = JSON.parse(await readFile(path.join(root, 'src/package.json'), 'utf8'));
const epoch = process.env.SOURCE_DATE_EPOCH;
if (epoch !== undefined && !/^\d+$/u.test(epoch)) {
    throw new Error('SOURCE_DATE_EPOCH must be a non-negative number of seconds since the Unix epoch.');
}
const builtAt = epoch === undefined ? new Date() : new Date(Number(epoch) * 1000);

const videoWorker = await build({
    absWorkingDir: root,
    entryPoints: ['ui/build/video-worker.mjs'],
    outfile: videoWorkerOutput,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    minify: true,
    metafile: true,
    write: false,
});

const bundle = await build({
    absWorkingDir: root,
    entryPoints: ['ui/renderer.mjs'],
    outfile: output,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    minify: true,
    define: {
        __SCREENFLOW_BUILD__: JSON.stringify({ version, builtAt: builtAt.toISOString() }),
        __SCREENFLOW_VIDEO_WORKER__: JSON.stringify(videoWorker.outputFiles[0].text),
    },
    metafile: true,
    write: false,
    plugins: [{
        name: 'svelte',
        setup(builder) {
            const styles = new Map();
            builder.onLoad({ filter: /\.svelte$/ }, async ({ path: filename }) => {
                const component = path.relative(root, filename).split(path.sep).join('/');
                const { js, css, warnings } = compile(await readFile(filename, 'utf8'), {
                    filename: component,
                    generate: 'client',
                    css: 'external',
                });
                let contents = js.code;
                if (css) {
                    const stylesheet = `${component}.css`;
                    styles.set(stylesheet, { contents: css.code, loader: 'css', resolveDir: path.dirname(filename) });
                    contents += `\nimport ${JSON.stringify(`svelte-css:${stylesheet}`)};`;
                }
                return { contents, resolveDir: path.dirname(filename), warnings: warnings.map(({ message }) => ({ text: message })) };
            });
            builder.onResolve({ filter: /^svelte-css:/ }, ({ path: specifier }) => ({
                path: specifier.slice('svelte-css:'.length), namespace: 'svelte-css',
            }));
            builder.onLoad({ filter: /.*/, namespace: 'svelte-css' }, ({ path: stylesheet }) => styles.get(stylesheet));
        },
    }],
});

const frameIndex = await build({
    absWorkingDir: root,
    entryPoints: ['ui/build/frame-index.mjs'],
    outfile: frameIndexOutput,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    minify: true,
    metafile: true,
    write: false,
});

const webSocket = await build({
    absWorkingDir: root,
    stdin: {
        contents: "module.exports = require('ws');",
        resolveDir: root,
    },
    outfile: webSocketOutput,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    minify: true,
    define: {
        'process.env.WS_NO_BUFFER_UTIL': '"1"',
        'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
    },
    metafile: true,
    write: false,
});

const packages = new Set();
const higgsfield = await build({
    absWorkingDir: root,
    entryPoints: ['ui/build/higgsfield-deps.mjs'],
    outfile: higgsfieldOutput,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    minify: true,
    metafile: true,
    write: false,
});
for (const inputs of [bundle.metafile.outputs[output].inputs, frameIndex.metafile.outputs[frameIndexOutput].inputs,
    videoWorker.metafile.outputs[videoWorkerOutput].inputs, webSocket.metafile.outputs[webSocketOutput].inputs,
    higgsfield.metafile.outputs[higgsfieldOutput].inputs]) {
    for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
        if (!bytesInOutput) continue;
        const dependency = file.match(/^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
        if (dependency) packages.add(dependency);
    }
}

const notices = [];
for (const dependency of [...packages].sort()) {
    const directory = path.join(root, dependency);
    const metadata = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
    const license = (await readdir(directory)).find((name) => /^licen[cs]e(?:\.[^.]+)?$/i.test(name));
    if (!license) throw new Error(`Missing distribution license for ${metadata.name}`);
    const notice = await readFile(path.join(directory, license), 'utf8');
    const source = metadata.name === 'mediabunny'
        ? `\nCorresponding source (see the src directory in this archive): https://registry.npmjs.org/mediabunny/-/mediabunny-${metadata.version}.tgz\n`
        : '';
    notices.push(`${metadata.name} ${metadata.version}\n${source}\n${notice.trim()}`);
}

await Promise.all([
    ...[...bundle.outputFiles, ...frameIndex.outputFiles, ...webSocket.outputFiles, ...higgsfield.outputFiles]
        .map((file) => writeFile(file.path, file.contents)),
    writeFile(path.join(root, 'src/THIRD_PARTY_NOTICES.txt'), `${notices.join('\n\n---\n\n')}\n`),
]);
