import assert from 'node:assert/strict';
import { test } from 'node:test';
import config from '../src/editor-layout.cjs';
import { dividerSize, measureEditorLayout } from '../ui/project-editor/panel-layout.mjs';

test('restores panel preferences and bounds them to the currently available window', () => {
    const saved = config.normalizeEditorLayout({
        eventWidth: 250, inspectorWidth: 310, compactEventWidth: 150, timelineHeight: 470,
    });
    const large = measureEditorLayout(1100, 690, saved);
    assert.deepEqual([large.events, large.inspector, large.timeline], [250, 310, 470]);
    const small = measureEditorLayout(630, 350, saved);
    assert.ok(small.events + small.inspector + 200 + 2 * dividerSize <= 630);
    assert.ok(small.events >= small.eventsMin && small.inspector >= small.inspectorMin);
    assert.equal(small.timeline, small.timelineMax);
    const narrow = measureEditorLayout(340, 290, saved);
    assert.ok(narrow.compact);
    assert.deepEqual([narrow.events, narrow.inspector, narrow.timeline], [150, 180, 146]);
    assert.deepEqual(measureEditorLayout(1100, 690, saved), large);
});

test('track heights have legacy defaults and keep independent bounded values', () => {
    const defaults = config.normalizeEditorLayout({ timelineHeight: 470 });
    assert.deepEqual([defaults.recordingTrackHeight, defaults.eventLaneHeight], [126, 46]);
    const saved = config.normalizeEditorLayout({ ...defaults, recordingTrackHeight: 180, eventLaneHeight: 110 });
    assert.deepEqual([saved.recordingTrackHeight, saved.eventLaneHeight, saved.timelineHeight], [180, 94, 470]);
    assert.equal(config.normalizeEditorLayout({ ...saved, recordingTrackHeight: 12 }).recordingTrackHeight, 48);
});
