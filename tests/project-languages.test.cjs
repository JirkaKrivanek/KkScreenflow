const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createProject } = require('../src/main/projects/projects.cjs');
const { cloneVersion, createEmptyVersion, readVersion } = require('../src/main/projects/versions.cjs');
const { editProject, readEditor } = require('../src/main/projects/edit-history.cjs');
const { projectLanguageCodes, isProjectLanguageList } = require('../src/project-languages.cjs');

test('new and legacy versions default to English and Czech, and project languages persist with undo and redo', async (t) => {
    const root = await fs.mkdtemp(path.join(tmpdir(), 'screenflow-project-languages-'));
    t.after(() => fs.rm(root, { force: true, recursive: true }));
    const { directory, id } = await createProject(root, 'Example', 'First');
    const edit = (action, payload, version = 'v1') => editProject(directory, id, version, action, payload);
    const read = (version = 'v1') => readEditor(directory, id, version);
    const change = (expected, languages, version) => edit('commit', { kind: 'languages', expected, languages }, version);
    const defaults = ['en', 'cs'];
    assert.deepEqual((await readVersion(directory, 'v1')).data.settings.languages, defaults);

    const legacy = await readVersion(directory, 'v1');
    delete legacy.data.settings.languages;
    await fs.writeFile(path.join(directory, 'v1', 'version.json'), JSON.stringify(legacy));
    assert.deepEqual((await read()).languages, defaults);
    assert.equal((await readVersion(directory, 'v1')).data.settings.languages, undefined);
    await change(defaults, ['en', 'cs', 'de']);
    await change(['en', 'cs', 'de'], ['de']);
    assert.deepEqual((await readVersion(directory, 'v1')).data.settings.languages, ['de']);
    for (const list of [[], ['de', 'de'], ['!']]) {
        await assert.rejects(change(['de'], list), { code: 'invalid-project-languages' });
    }
    await assert.rejects(change(defaults, ['en']), { code: 'project-languages-conflict' });
    assert.deepEqual((await edit('undo')).languages, ['en', 'cs', 'de']);
    assert.deepEqual((await edit('redo')).languages, ['de']);

    const clone = await cloneVersion(directory, 'v1', 'Copy');
    assert.deepEqual((await read(clone.id)).languages, ['de']);
    await change(['de'], ['de', 'fr'], clone.id);
    assert.deepEqual((await read()).languages, ['de']);
    const empty = await createEmptyVersion(directory, 'Empty');
    assert.deepEqual((await read(empty.id)).languages, defaults);
});

test('the language catalog has a display name for each code in both UI locales', () => {
    assert.ok(isProjectLanguageList(projectLanguageCodes));
    for (const locale of ['cs', 'en']) {
        const names = new Intl.DisplayNames(locale, { type: 'language', fallback: 'none' });
        for (const code of projectLanguageCodes) assert.ok(names.of(code), `${locale}: ${code}`);
    }
});
