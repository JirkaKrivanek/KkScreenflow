<script>
    import { onMount, tick, untrack } from 'svelte';
    import { timelineAxis, trimPointerTime, trimScrollSpace, committedScale } from './timeline-axis.mjs';
    import EditorPanel from './EditorPanel.svelte';
    import SourceThumbnails from './SourceThumbnails.svelte';
    import { draggedPlayheadAnchor, formatFrameDuration, formatFrameTime, rulerTicks, trimSourceRange, voiceoverEndTime } from './source-time.mjs';
    import { diamondMarkerWidth, eventTracks, eventLabel, eventAppearance, eventEndTime, markerBox } from './event-layout.mjs';
    import { shortcutTitle, shortcutAria } from '../shortcuts.mjs';
    import projectEvents from '../../src/project-event.cjs';
    import projectMarkers from '../../src/project-markers.cjs';
    import layoutConfig from '../../src/editor-layout.cjs';
    import zoomEvents from '../../src/zoom-event.cjs';
    import { placeZoom, trimZoom, zoomMoveGaps, zoomPlacementAxis } from './zoom-placement.mjs';
    import retimeEvent from '../../src/retime-event.cjs';
    import { createRetimePlacement, placeRetime, trimRetime } from './retime-placement.mjs';
    import EventIcon from './EventIcon.svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import { timelineStops, neighboringStop } from './timeline-navigation.mjs';
    import { draftVoiceoverEndAnchor, draftVoiceoverSpan, nearestBoundary, pickSnap, sourceSnapPoints, snapPointsWithPlayhead, voiceoverJoinAnchor } from './timeline-snapping.mjs';
    import { createGroupPlacement, eventTimeRange } from './group-placement.mjs';

    const { shiftedFrame, hasSourceRange, sourceRangeLimits, canOffsetEvent } = projectEvents;
    const { isZoom } = zoomEvents;
    const { isRetime, isCut, isFreeze, isSpeedChange, retimeSourceLimits } = retimeEvent;
    const { shiftedMarkerFrame } = projectMarkers;

    let {
        clip, media, display, clock, frame, text, platform, shortcuts, onSeek, events, allEvents, makeRetimeClock, selectedIds, onSelect, onDeselect, onMove, onResize, busy,
        onSelectEvents, onSelectionPreview, onMoveGroup, canMoveRetimedGroup,
        onDragStart, onMovePreview, warnings, voiceoverDurations, markers, snapping, onToggleMarker, onClearMarkers, onToggleSnap,
        canAddMarker, editorLayout, onTrackHeights, canScanScenes, onScanScenes, selectedMarker, onSelectMarker, onMoveMarker, retimeOffset = 0,
        initialView, onRestorePlayhead, onSaveView, sources,
    } = $props();

    function filmstrip(source, shown) {
        const start = shown.position(source.source);
        const end = shown.boundary(source.source + source.count);
        const duration = Math.max(0, end - start);
        return { start, duration, frameAt: (time) => shown.frameAt(start + time), seekTime: shown.seekTime };
    }
    let viewport;
    let ruler;
    let content;
    const trackGap = 8;
    let labels;
    let labelsWidth = $state(0);
    let viewportWidth = $state(0);
    let gutter = $derived(labelsWidth + trackGap);
    let width = $derived(Math.max(0, viewportWidth - gutter));
    let scrollLeft = $state(0);
    let scrollTop = $state(0);
    let scale = $state(1);
    let viewRestored = $state(false);
    let restoringView = false;
    let position = $derived(layoutClock ? layoutClock.position(frame, retimeOffset) / layoutClock.duration : 0);

    const { trackHeight, trackHeights } = layoutConfig;
    const recordingTrackHeight = $derived(trackHeight('recordingTrackHeight', editorLayout.recordingTrackHeight));
    const eventLaneHeight = $derived(trackHeight('eventLaneHeight', editorLayout.eventLaneHeight));
    let ticks = $derived(layoutClock && timelineWidth ? rulerTicks(layoutClock.duration, timelineWidth,
        (scrollLeft - 70) / timelineWidth * layoutClock.duration, (scrollLeft + width + 70) / timelineWidth * layoutClock.duration) : []);
    let secondTicks = $derived(ticks.filter((tick) => tick.second));
    const timeLabel = $derived(clock?.picture ? text.outputTime : text.sourceTime);
    const visibleMarkers = $derived(clock ? markers.filter(({ frame }) => frame < clock.count) : []);
    const snapPoints = $derived(sourceSnapPoints(clock, visibleMarkers, events, voiceoverDurations, displayAxis.pixelsPerSecond));
    let snapGuide = $state(null);
    let heldSnapKey;
    let canceledPointer;
    let gesture = $state.raw(null);
    let selectionRectangle = $state.raw(null);
    let dragPreview = $state.raw(null);
    let dragHead = $state.raw(null);
    let durationFeedback = $state.raw(null);
    let keyboardPreview = $state.raw(null);
    const draftRetime = $derived(dragPreview?.retimeEdit ? dragPreview : keyboardPreview?.retimeEdit ? keyboardPreview : null);
    const groupDraft = $derived(dragPreview?.group);
    const draftClock = $derived(groupDraft?.clock ?? draftRetime?.clock);
    const trim = $derived(dragPreview?.trim);
    const displayAxis = $derived(timelineAxis(clock, draftClock, width, scale, trim));
    const layoutClock = $derived(displayAxis.shown);
    const timelineWidth = $derived(displayAxis.pixels);
    const scrollSpace = $derived(trim ? trimScrollSpace(trim, timelineWidth, width, scrollLeft, dragPreview.shift, clock.fps) : 0);
    const layoutEvents = $derived(groupDraft ? events.map((event) => groupDraft.moved.get(event.id) ?? event) : draftRetime
        ? events.map((event) => event.id === draftRetime.id ? { ...event, ...draftRetime.retimeEdit } : event) : events);
    const tracks = $derived(eventTracks(layoutEvents.filter((event) => !isRetime(event)), layoutClock, timelineWidth, voiceoverDurations));
    const orderedTracks = $derived([
        tracks.find((group) => group.track === 'clicks'),
        tracks.find((group) => group.track === 'zooms'),
        { track: 'recording' },
        tracks.find((group) => group.track === 'voiceovers'),
    ].filter(Boolean));
    const retimes = $derived(layoutClock?.picture ? layoutEvents.filter((event) => layoutClock.picture.ranges.has(event.id)) : []);
    const cutRowHeight = 26;
    const cutLayout = $derived.by(() => {
        const stacks = new Map();
        if (!clock || !timelineWidth) return { stacks, height: recordingTrackHeight };
        const toPixels = (time) => time * displayAxis.pixelsPerSecond;
        const halfWidth = diamondMarkerWidth / 2;
        const markerCenter = (time) => Math.max(halfWidth, Math.min(timelineWidth - halfWidth, toPixels(time)));
        const expanded = retimes.find(({ id }) => id === layoutClock.expandedCutId);
        const expandedEdges = expanded ? [layoutClock.eventPosition(expanded), layoutClock.eventEnd(expanded)].map(toPixels) : [];
        const collapsed = retimes.filter((event) => isCut(event) && event !== expanded)
            .map((event) => ({ event, center: markerCenter(layoutClock.eventPosition(event)) }))
            .sort((left, right) => left.center - right.center || left.event.frame - right.event.frame);
        const laneCenters = [];
        for (const { event, center } of collapsed) {
            let lane = expandedEdges.some((edge) => Math.abs(edge - center) < diamondMarkerWidth) ? 1 : 0;
            while (center - (laneCenters[lane] ?? -Infinity) < diamondMarkerWidth) lane += 1;
            laneCenters[lane] = center;
            stacks.set(event.id, lane);
        }
        return { stacks, height: Math.max(recordingTrackHeight, laneCenters.length * cutRowHeight + 2) };
    });
    let positionPreview = $derived(groupDraft ? null : dragPreview ?? keyboardPreview);
    let itemPosition = $derived(clock && positionPreview ? clock.position(positionPreview.frame, positionPreview.retimeOffset) / clock.duration : 0);
    let headPreview = $derived(dragHead ?? keyboardPreview);
    let headFrame = $derived(headPreview?.frame ?? frame);
    let previewPosition = $derived(clock ? layoutClock.position(headFrame, headPreview?.retimeOffset ?? (headPreview ? 0 : retimeOffset)) / layoutClock.duration : 0);
    let headTime = $derived(clock?.picture ? formatFrameDuration(previewPosition * layoutClock.duration, clock.fps) || '00:00.000'
        : formatFrameTime(clock, headFrame));
    let autoscroll;
    let wheelResize;

    $effect(() => {
        if (!clock || !width || restoringView) return;
        restoringView = true;
        void restoreView(initialView);
    });

    $effect(() => {
        if (!viewRestored || !clock || !timelineWidth || draftClock) return;
        const view = { scale, left: scrollLeft / timelineWidth, top: scrollTop, frame, retimeOffset };
        untrack(() => onSaveView(view));
    });

    async function restoreView(view) {
        scale = view?.scale ?? 1;
        await tick();
        if (!viewport?.isConnected || !clock) {
            restoringView = false;
            return;
        }
        viewport.scrollLeft = (view?.left ?? 0) * timelineWidth;
        viewport.scrollTop = view?.top ?? 0;
        readScroll();
        onRestorePlayhead(view?.source);
        viewRestored = true;
    }

    function readScroll() {
        scrollLeft = viewport.scrollLeft;
        scrollTop = viewport.scrollTop;
        if (gesture && !gesture.releasing && (gesture.marquee || gesture.groupItems)) gesture.moved = true;
    }

    const stops = $derived(timelineStops(clock, snapPoints));

    export function navigationTarget(direction) {
        return neighboringStop(stops, clock.position(frame, retimeOffset), direction);
    }

    export function saveView() {
        if (viewRestored && clock && timelineWidth && viewport && !draftClock) {
            onSaveView({ scale, left: viewport.scrollLeft / timelineWidth, top: viewport.scrollTop, frame, retimeOffset });
        }
    }

    export function isDraggingEvent() {
        return Boolean(gesture || dragPreview);
    }

    export function setDragFollow(enabled) {
        if (!clock || !gesture?.playhead || !dragHead) return;
        const active = draftClock ?? clock;
        const time = active.position(dragHead.frame, dragHead.retimeOffset);
        const eventTime = groupDraft ? active.eventPosition(groupDraft.item)
            : dragPreview.retimeEdit ? active.eventPosition({ ...gesture.item, ...dragPreview.retimeEdit })
            : active.position(dragPreview.frame, dragPreview.retimeOffset);
        gesture.playhead = { time, offset: enabled ? time - eventTime : null };
    }

    export function holdSnap(key) {
        if (heldSnapKey) return;
        heldSnapKey = key;
        if (gesture && clock) updatePointer();
    }

    export function releaseSnap(key) {
        if (!heldSnapKey || (key && key !== heldSnapKey)) return;
        heldSnapKey = undefined;
        if (gesture && clock) updatePointer();
    }

    export function showKeyboardPosition(frame, id, retimeOffset) {
        keyboardPreview = { frame, id, retimeOffset };
        void reveal();
    }

    export function showKeyboardRetime(event, proposed, anchor) {
        keyboardPreview = { id: event.id, ...anchor, retimeEdit: event, clock: proposed };
        void reveal();
    }

    export function clearKeyboardPosition() {
        keyboardPreview = null;
    }

    function resizeTracks(event) {
        const field = event.target.closest('[data-track-height]')?.dataset.trackHeight;
        if (!field || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)
            || !event.deltaY) return;
        event.preventDefault();
        const direction = Math.sign(event.deltaY);
        if (wheelResize?.field !== field || wheelResize.direction !== direction || event.timeStamp - wheelResize.last > 200) {
            wheelResize = { field, direction, remainder: 0 };
        }
        wheelResize.last = event.timeStamp;
        const multiplier = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? 72 : 1;
        wheelResize.remainder += Math.min(96, Math.abs(event.deltaY) * multiplier);
        const steps = Math.floor(wheelResize.remainder / 18);
        if (!steps) return;
        wheelResize.remainder %= 18;
        const current = field === 'recordingTrackHeight' ? recordingTrackHeight : eventLaneHeight;
        const next = trackHeight(field, current - direction * steps * trackHeights[field].step);
        if (next !== current) onTrackHeights({ [field]: next });
    }

    onMount(() => {
        let resizeFrame;
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(resizeFrame);
            resizeFrame = requestAnimationFrame(() => {
                const scrollbar = viewport.offsetWidth - viewport.clientWidth;
                viewportWidth = viewport.getBoundingClientRect().width - scrollbar;
                labelsWidth = labels.getBoundingClientRect().width;
            });
        });
        observer.observe(viewport);
        observer.observe(labels);
        labels.addEventListener('wheel', resizeTracks, { passive: false });
        return () => {
            observer.disconnect();
            labels.removeEventListener('wheel', resizeTracks);
            cancelAnimationFrame(resizeFrame);
            cancelAnimationFrame(autoscroll);
            onSelectionPreview(null);
            onMovePreview(null);
        };
    });

    export async function zoom(action) {
        if (!clock || !viewport || gesture || dragPreview) return;
        const next = action === 'zoomFit' ? 1 : action === 'zoomIn' ? Math.min(32, scale * 2) : Math.max(1, scale / 2);
        if (next === scale) return;
        const total = viewport.scrollWidth - gutter;
        if (total <= 0) return;
        const left = viewport.scrollLeft;
        const view = width;
        const playheadX = position * total;
        const anchorX = playheadX >= left && playheadX <= left + view ? playheadX - left : view / 2;
        const anchor = (left + anchorX) / total;
        scale = next;
        await tick();
        viewport.scrollLeft = scale === 1 ? 0 : anchor * (viewport.scrollWidth - gutter) - anchorX;
    }

    export async function reveal() {
        await tick();
        if (!viewport || !clock) return;
        const pixel = previewPosition * timelineWidth;
        const margin = 12;
        if (pixel < viewport.scrollLeft + margin) viewport.scrollLeft = pixel - margin;
        else if (pixel > viewport.scrollLeft + width - margin) {
            viewport.scrollLeft = pixel - width + margin;
        }
    }

    function pointerTime() {
        if (gesture.trim) return trimPointerTime(gesture.trim, gesture.x, viewport.scrollLeft);
        const bounds = ruler.getBoundingClientRect();
        const x = gesture.x - gesture.offset;
        const fraction = Math.min(1, Math.max(0, (x - bounds.left) / bounds.width));
        return fraction * clock.duration;
    }

    function snap(anchors, resolve, points = snapPoints) {
        const active = snapping !== Boolean(heldSnapKey);
        // Keep the committed playhead as the target while a drag previews a different playhead position.
        const playhead = gesture.item ? { frame, retimeOffset } : null;
        gesture.snap = active ? pickSnap(snapPointsWithPlayhead(points, clock, playhead), anchors, displayAxis.pixelsPerSecond,
            gesture.snap, gesture.item?.id, resolve, gesture.item?.type === 'voiceover' && voiceoverDurations.has(gesture.item.id)) : null;
        snapGuide = gesture.snap?.time ?? null;
        return gesture.snap?.value;
    }

    function snappedTrim(time) {
        const { edge, item, limits } = gesture;
        return snap([{ edge, time }], (side, target) => {
            const trim = trimSourceRange(clock, item, side, target, false, limits);
            if (side === 'start' && trim.frame === clock.nearestFrame(target)) return trim;
            if (side === 'end' && trim.frame + trim.durationFrames === nearestBoundary(clock, target)) return trim;
        });
    }

    function snappedMove(time) {
        const event = gesture.item;
        const anchors = [{ edge: 'start', time }];
        const voiceDuration = event.type === 'voiceover' ? voiceoverDurations.get(event.id) : 0;
        const draftSpan = draftVoiceoverSpan(event, voiceoverDurations, displayAxis.pixelsPerSecond);
        const durationFrames = hasSourceRange(event) ? event.durationFrames : 0;
        if (durationFrames) {
            const start = clock.nearestFrame(time);
            const duration = clock.boundary(start + durationFrames) - clock.position(start);
            anchors.push({ edge: 'end', time: time + duration });
        } else if (draftSpan) {
            anchors.push({ edge: 'end', time: time + draftSpan });
        } else if (voiceDuration) {
            const end = voiceoverEndTime(clock, { ...event, ...clock.nearestAnchor(time) }, time, voiceDuration);
            anchors.push({ edge: 'end', time: end });
        }
        return snap(anchors, (edge, target, point) => {
            if (draftSpan && edge === 'end') {
                const anchor = draftVoiceoverEndAnchor(clock, target, draftSpan);
                return anchor && moveTarget(anchor.frame) === anchor.frame ? anchor : null;
            }
            if (voiceDuration > 0 && point.voiceEdge && point.voiceEdge !== edge) {
                return voiceoverJoinAnchor(clock, edge, target, voiceDuration);
            }
            const voiceEnd = edge === 'end' && voiceDuration > 0;
            const outputTime = voiceEnd ? clock.outputTime?.(target) ?? target : target;
            if (voiceEnd && outputTime < voiceDuration) return null;
            const anchor = voiceEnd
                ? (clock.playback ?? clock).nearestAnchor(outputTime - voiceDuration)
                : clock.nearestAnchor(target);
            const frame = edge === 'end' && durationFrames ? nearestBoundary(clock, target) - durationFrames : anchor.frame;
            if (moveTarget(frame) !== frame) return null;
            const offset = !gesture.marker && canOffsetEvent(event) ? anchor.retimeOffset : 0;
            if (point.playhead || (voiceEnd && clock.playback)) {
                const start = clock.position(frame, offset);
                let boundary = start;
                if (voiceEnd) boundary = voiceoverEndTime(clock, { ...event, frame, retimeOffset: offset }, start, voiceDuration);
                else if (edge === 'end') boundary = clock.boundary(frame + durationFrames);
                const tolerance = voiceEnd ? .51 / clock.fps : 1e-8;
                if (Math.abs(boundary - target) > tolerance) return null;
            }
            return { frame, retimeOffset: offset };
        });
    }

    function moveTarget(frame) {
        return gesture.marker ? shiftedMarkerFrame(gesture.item, frame, clock.count, markers)
            : shiftedFrame(gesture.item, frame, clock.count, events);
    }

    function previewItem(edit) {
        dragPreview = { id: gesture.item.id, ...edit };
        const anchor = { frame: edit.frame, retimeOffset: edit.retimeOffset ?? 0 };
        dragHead = gesture.marker ? anchor : draggedPlayheadAnchor(clock, clock.position(anchor.frame, anchor.retimeOffset),
            gesture.playhead, dragHead ?? { frame, retimeOffset });
        onMovePreview(dragHead.frame, dragHead.retimeOffset);
    }

    function updateCut(time) {
        const { item, edge, shift } = gesture;
        if (!gesture.cutGaps) gesture.cutGaps = createRetimePlacement(clock, allEvents, item);
        const clip = clock.picture?.byFrame?.(item.frame);
        const limits = retimeSourceLimits(item, allEvents, clip?.sourceEnd ?? clock.count, clip?.source);
        const resolve = (side, target, rounded) => {
            if (edge) return trimSourceRange(clock, item, side, target, rounded,
                { ...limits, first: Math.max(limits.earliestStart, clip?.source ?? 0) });
            return placeRetime(gesture.cutGaps, rounded ? Math.round(target) : target,
                item, gesture.gap, 3 / displayAxis.pixelsPerSecond, side)?.edit;
        };
        const anchors = edge ? [{ edge, time }] : [{ edge: 'start', time }];
        const edit = snap(anchors, (side, target) => {
            const result = resolve(side, target, false);
            if (!result) return null;
            const boundary = side === 'end' ? item.frame + result.durationFrames : result.frame;
            return Math.abs(clock.boundary(boundary) - target) <= .51 / clock.fps ? result : null;
        }) ?? resolve(edge ?? 'start', time, shift);
        if (!edit || (edit.frame === (dragPreview?.frame ?? item.frame)
            && (edit.durationFrames ?? item.durationFrames) === (dragPreview?.retimeEdit?.durationFrames ?? item.durationFrames))) return;
        const next = { ...item, ...edit };
        const proposed = makeRetimeClock(allEvents.map((event) => event.id === item.id ? next : event), item.id);
        if (!proposed) return;
        dragPreview = { id: item.id, frame: next.frame, retimeEdit: edit, clock: proposed };
        dragHead = draggedPlayheadAnchor(proposed, proposed.eventPosition(next), gesture.playhead, dragHead ?? { frame, retimeOffset });
        onMovePreview(dragHead.frame, dragHead.retimeOffset);
        if (edge) durationFeedback = {
            left: Math.max(4, Math.min(window.innerWidth - 104, gesture.x + 12)), top: Math.max(4, gesture.y - 32),
            seconds: proposed.eventEnd(next) - proposed.eventPosition(next),
        };
    }

    function updateRetime(time) {
        const { item, edge, shift } = gesture;
        if (!Object.hasOwn(gesture, 'base')) {
            const others = allEvents.filter((event) => event.id !== item.id);
            gesture.base = makeRetimeClock(others);
            if (!gesture.base) return;
            gesture.gaps = createRetimePlacement(gesture.base, others, item);
            gesture.snapPoints = sourceSnapPoints(gesture.base, visibleMarkers, events.filter((event) => event.id !== item.id), voiceoverDurations, displayAxis.pixelsPerSecond);
        }
        if (!gesture.base) return;
        const draft = (edit) => {
            const previous = gesture.lastDraft;
            if (previous && Object.keys(edit).every((key) => previous.edit[key] === edit[key])) return previous.result;
            const next = { ...item, ...edit };
            const proposed = makeRetimeClock(allEvents.map((event) => event.id === item.id ? next : event));
            const fits = proposed?.picture && proposed.eventPosition(next) >= 0
                && proposed.eventEnd(next) <= proposed.duration + 1e-8;
            const result = fits ? { next, edit, proposed } : null;
            gesture.lastDraft = { edit, result };
            return result;
        };
        let candidate;
        if (edge) {
            candidate = snap([{ edge, time }], (side, target) => {
                const result = draft(trimRetime(clock, gesture.base, allEvents, item, side, target, false));
                const boundary = side === 'start' ? result?.proposed.eventPosition(result.next) : result?.proposed.eventEnd(result.next);
                return Math.abs(boundary - target) <= .51 / clock.fps ? result : null;
            }) ?? draft(trimRetime(clock, gesture.base, allEvents, item, edge, time, shift));
        } else {
            const position = shift ? Math.round(time) : time;
            const placement = placeRetime(gesture.gaps, position, item, gesture.gap, 3 / displayAxis.pixelsPerSecond);
            if (!placement) return;
            gesture.gap = placement.gap;
            const span = clock.eventEnd(item) - clock.eventPosition(item);
            const anchors = [{ edge: 'start', time }, { edge: 'end', time: time + span }];
            candidate = snap(anchors, (side, target) => {
                const { edit } = placeRetime([placement.gap], target, item, undefined, 0, side);
                const result = draft(edit);
                const boundary = side === 'start' ? result?.proposed.eventPosition(result.next) : result?.proposed.eventEnd(result.next);
                return Math.abs(boundary - target) <= .51 / clock.fps ? result : null;
            }, gesture.snapPoints) ?? draft(placement.edit);
        }
        if (!candidate) return;
        const { next, edit, proposed } = candidate;
        const previous = dragPreview?.retimeEdit;
        if (previous && dragPreview.shift === shift && Object.keys(edit).every((key) => previous[key] === edit[key])) return;
        dragPreview = { id: item.id, frame: next.frame, retimeEdit: edit, clock: proposed, trim: gesture.trim, shift };
        dragHead = draggedPlayheadAnchor(proposed, proposed.eventPosition(next), gesture.playhead, dragHead ?? { frame, retimeOffset });
        onMovePreview(dragHead.frame, dragHead.retimeOffset);
        if (edge) durationFeedback = {
            left: Math.max(4, Math.min(window.innerWidth - 104, gesture.x + 12)), top: Math.max(4, gesture.y - 32),
            seconds: proposed.eventEnd(next) - proposed.eventPosition(next),
        };
    }

    function updateZoom(time) {
        const { item, edge, shift } = gesture;
        if (!gesture.zoomAxis) {
            gesture.zoomAxis = zoomPlacementAxis(clock, allEvents);
            if (!gesture.zoomAxis) return;
            gesture.gaps = zoomMoveGaps(gesture.zoomAxis, item);
        }
        const axis = gesture.zoomAxis;
        const start = clock.eventPosition(item);
        const end = clock.eventEnd(item);
        let target = time;
        if (shift) {
            if (edge === 'start') target = end - Math.max(1, Math.round(end - time));
            else if (edge === 'end') target = start + Math.max(1, Math.round(time - start));
            else target = Math.round(time);
        }

        const placement = edge ? trimZoom(axis, item, edge, target)
            : placeZoom(axis, gesture.gaps, item, target, 'start', gesture.gap, 3 / displayAxis.pixelsPerSecond);
        if (!placement) return;
        gesture.gap = placement.gap;
        const proposed = { ...item, ...placement.edit };
        const proposedSpan = clock.eventEnd(proposed) - clock.eventPosition(proposed);
        const anchors = edge ? [{ edge, time }] : [{ edge: 'start', time }, { edge: 'end', time: time + proposedSpan }];
        const snapped = snap(anchors, (side, point) => {
            const result = edge ? trimZoom(axis, item, side, point) : placeZoom(axis, [placement.gap], item, point, side);
            return result && Math.abs(result.boundary - point) <= .51 / clock.fps ? result.edit : null;
        });
        const edit = snapped ?? placement.edit;
        if (dragPreview?.frame !== edit.frame || dragPreview?.retimeOffset !== edit.retimeOffset
            || dragPreview?.durationFrames !== edit.durationFrames) previewItem(edit);
        if (edge) {
            const edited = { ...item, ...edit };
            durationFeedback = {
                left: Math.max(4, Math.min(window.innerWidth - 104, gesture.x + 12)), top: Math.max(4, gesture.y - 32),
                seconds: clock.eventEnd(edited) - clock.eventPosition(edited),
            };
        }
    }

    function selectionPoint(x, y, bounds) {
        const view = viewport.getBoundingClientRect();
        const top = ruler.closest('.time-strip').getBoundingClientRect().bottom;
        return {
            x: Math.max(0, Math.min(bounds.width, Math.max(view.left + gutter, Math.min(view.left + viewport.clientWidth, x)) - bounds.left)),
            y: Math.max(0, Math.min(bounds.height, Math.max(top, Math.min(view.top + viewport.clientHeight, y)) - bounds.top)),
        };
    }

    function updateSelection() {
        const { x, y, startX, startY, origin, boxes } = gesture;
        if (!selectionRectangle && Math.hypot(x - startX, y - startY) < 3) return;
        if (!selectionRectangle) onDragStart(false);
        const point = selectionPoint(x, y, content.getBoundingClientRect());
        const left = Math.min(point.x, origin.x);
        const right = Math.max(point.x, origin.x);
        const top = Math.min(point.y, origin.y);
        const bottom = Math.max(point.y, origin.y);
        selectionRectangle = { left, top, width: right - left, height: bottom - top };
        const hits = boxes.filter((box) => box.right > left && box.left < right && box.bottom > top && box.top < bottom)
            .map(({ id }) => id);
        if (!gesture.hits || hits.length !== gesture.hits.length || hits.some((id, index) => id !== gesture.hits[index])) {
            gesture.hits = hits;
            onSelectionPreview(hits);
        }
    }

    function updateGroup(time) {
        const { group, item, playhead } = gesture;
        if (!group) return;
        const { start, end } = group.ranges.get(item.id);
        const target = gesture.shift ? Math.round(time) : time;
        const pixelTime = 1 / displayAxis.pixelsPerSecond;
        const anchors = [{ edge: 'start', time }];
        const draftSpan = draftVoiceoverSpan(item, voiceoverDurations, displayAxis.pixelsPerSecond);
        const span = draftSpan || end - start;
        if (span > 0) anchors.push({ edge: 'end', time: time + span });
        const snapped = snap(anchors, (edge, target, point) => {
            if (draftSpan && edge === 'end') return target < draftSpan ? null : group.exact(target - draftSpan, 'start');
            return group.exact(target, edge, point.voiceEdge);
        }, gesture.snapPoints);
        if (snapped) {
            gesture.search = null;
            previewGroup(snapped, playhead);
        } else {
            gesture.search = group.nearest(target, groupDraft, 3 * pixelTime);
            advanceGroupSearch();
        }
    }

    function advanceGroupSearch() {
        const deadline = performance.now() + 4;
        do {
            const result = gesture.search.next();
            if (result.done) {
                gesture.search = null;
                previewGroup(result.value, gesture.playhead);
                return;
            }
        } while (performance.now() < deadline);
    }

    function previewGroup(result, playhead) {
        if (!result) {
            if (groupDraft) {
                dragPreview = null;
                dragHead = null;
                onMovePreview(null);
            }
            return;
        }
        if (groupDraft?.index === result.index) return;
        dragPreview = { group: result };
        dragHead = draggedPlayheadAnchor(result.clock, result.clock.eventPosition(result.item),
            playhead, dragHead ?? { frame, retimeOffset });
        onMovePreview(dragHead.frame, dragHead.retimeOffset);
    }

    function updatePointer() {
        if (gesture.marquee) {
            updateSelection();
            return;
        }
        const time = pointerTime();
        if (gesture.item) {
            if (!gesture.dragging && Math.abs(gesture.x - gesture.startX) < 3) return;
            if (!gesture.dragging) {
                gesture.dragging = true;
                const follow = onDragStart(!gesture.marker);
                if (!gesture.marker) {
                    const time = clock.position(frame, retimeOffset);
                    gesture.playhead = { time, offset: follow ? time - clock.eventPosition(gesture.item) : null };
                }
            }
            if (gesture.groupItems) {
                updateGroup(time);
                return;
            }
            const event = gesture.item;
            if (isRetime(event)) {
                if (isCut(event)) updateCut(time);
                else updateRetime(time);
                return;
            }
            if (isZoom(event)) {
                updateZoom(time);
                return;
            }
            if (gesture.edge) {
                const trim = snappedTrim(time) ?? trimSourceRange(clock, event, gesture.edge, time, gesture.shift, gesture.limits);
                const seconds = clock.boundary(trim.frame + trim.durationFrames) - clock.position(trim.frame);
                if (dragPreview?.frame !== trim.frame || dragPreview?.durationFrames !== trim.durationFrames) previewItem(trim);
                const left = Math.max(4, Math.min(window.innerWidth - 104, gesture.x + 12));
                const top = Math.max(4, gesture.y - 32);
                durationFeedback = { left, top, seconds };
            } else {
                const position = gesture.shift ? Math.round(time) : time;
                const anchor = snappedMove(time) ?? clock.nearestAnchor(position);
                const frame = moveTarget(anchor.frame);
                const offset = frame === anchor.frame && !gesture.marker && canOffsetEvent(event) ? anchor.retimeOffset : 0;
                if (dragPreview?.frame !== frame || dragPreview?.retimeOffset !== offset) {
                    previewItem({ frame, retimeOffset: offset });
                }
            }
        } else {
            if (Math.abs(gesture.x - gesture.startX) >= 3) gesture.dragging = true;
            const snapped = gesture.dragging && snap([{ edge: 'start', time }], (_edge, target) => clock.nearestAnchor(target));
            const anchor = snapped || (gesture.shift ? clock.nearestAnchor(Math.round(time)) : clock.anchorAt(time));
            onSeek(anchor.frame, false, anchor.retimeOffset);
        }
    }

    function followPointer() {
        if (!gesture || !clock) return;
        if (gesture.releasing) {
            if (gesture.search) advanceGroupSearch();
            if (!gesture.search) void finish(true);
            else autoscroll = requestAnimationFrame(followPointer);
            return;
        }
        const box = viewport.getBoundingClientRect();
        const left = gesture.x - box.left - gutter;
        const right = box.right - gesture.x;
        const edge = 25;
        const delta = left < edge ? -Math.min(18, (edge - left) / 2)
            : right < edge ? Math.min(18, (edge - right) / 2) : 0;
        const previousX = viewport.scrollLeft;
        const previousY = viewport.scrollTop;
        if (delta && (gesture.marquee ? selectionRectangle : !gesture.item || gesture.dragging)) viewport.scrollLeft += delta;
        if (selectionRectangle) {
            const top = gesture.y - ruler.closest('.time-strip').getBoundingClientRect().bottom;
            const bottom = box.top + viewport.clientHeight - gesture.y;
            if (top < edge) viewport.scrollTop -= Math.min(18, (edge - top) / 2);
            else if (bottom < edge) viewport.scrollTop += Math.min(18, (edge - bottom) / 2);
        }
        if (gesture.moved || viewport.scrollLeft !== previousX || viewport.scrollTop !== previousY) {
            gesture.moved = false;
            updatePointer();
        } else if (gesture.search) advanceGroupSearch();
        autoscroll = requestAnimationFrame(followPointer);
    }

    function start(event) {
        if (!clock || gesture || dragPreview || !event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        ruler.focus({ preventScroll: true });
        const bounds = ruler.getBoundingClientRect();
        const offset = event.target.closest('.playhead-handle') ? event.clientX - (bounds.left + previewPosition * bounds.width) : 0;
        gesture = { id: event.pointerId, x: event.clientX, startX: event.clientX, offset, shift: event.shiftKey };
        viewport.setPointerCapture(gesture.id);
        updatePointer();
        autoscroll = requestAnimationFrame(followPointer);
    }

    function startSelection(event) {
        canceledPointer = undefined;
        if (!clock || gesture || dragPreview || !event.isPrimary || event.button !== 0
            || !content.contains(event.target) || event.target.closest('button')) return;
        event.preventDefault();
        ruler.focus({ preventScroll: true });
        const { clientX: x, clientY: y } = event;
        const bounds = content.getBoundingClientRect();
        const boxes = Array.from(content.querySelectorAll('[data-timeline-event]'), (element) => {
            const box = element.getBoundingClientRect();
            return {
                id: element.dataset.timelineEvent, left: box.left - bounds.left, right: box.right - bounds.left,
                top: box.top - bounds.top, bottom: box.bottom - bounds.top,
            };
        });
        gesture = { id: event.pointerId, marquee: true, x, y, startX: x, startY: y, origin: selectionPoint(x, y, bounds), boxes };
        viewport.setPointerCapture(gesture.id);
        autoscroll = requestAnimationFrame(followPointer);
    }

    function startItem(event, item, position, marker = false) {
        if (!clock || gesture || dragPreview || !event.isPrimary || event.button !== 0) return;
        if (busy) {
            if (marker) onSelectMarker(item, false);
            else onSelect(item);
            return;
        }
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        const bounds = ruler.getBoundingClientRect();
        const edge = (hasSourceRange(item) || isFreeze(item)) ? event.target.closest('.duration-handle')?.dataset.edge : undefined;
        const limits = edge && !isRetime(item) && !isZoom(item)
            ? sourceRangeLimits(item, events, clock.count) : undefined;
        if (limits && limits.maxDuration < 1) return;
        const groupItems = !marker && selectedIds.size > 1 && selectedIds.has(item.id)
            ? events.filter(({ id }) => selectedIds.has(id)) : null;
        const group = groupItems && createGroupPlacement({ clock, allEvents, group: groupItems, grabbed: item,
            durations: voiceoverDurations, makeClock: makeRetimeClock, validateRetime: canMoveRetimedGroup });
        const ratio = group ? group.origin / clock.duration : edge === 'end' ? clock.eventEnd(item) / clock.duration : position;
        const offset = event.clientX - (bounds.left + ratio * bounds.width);
        gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, offset,
            item, marker, edge, limits, shift: event.shiftKey, groupItems, group };
        if (!groupItems && edge && (isFreeze(item) || isSpeedChange(item))) {
            gesture.trim = {
                x: event.clientX, left: viewport.scrollLeft, top: viewport.scrollTop,
                time: ratio * clock.duration, pixelsPerSecond: displayAxis.pixelsPerSecond, extend: edge === 'end',
            };
        }
        if (groupItems) {
            gesture.original = { allEvents, clock, voiceoverDurations };
            gesture.snapPoints = snapPoints.filter(({ itemId }) => !selectedIds.has(itemId));
        }
        viewport.setPointerCapture(gesture.id);
        autoscroll = requestAnimationFrame(followPointer);
    }

    function move(event) {
        if (!clock || event.pointerId !== gesture?.id) return;
        if (gesture.x === event.clientX && (!(gesture.edge || gesture.marquee) || gesture.y === event.clientY)
            && gesture.shift === event.shiftKey) return;
        gesture.x = event.clientX;
        gesture.y = event.clientY;
        gesture.shift = event.shiftKey;
        gesture.moved = true;
    }

    function updateShift(event) {
        if (!gesture) return;
        if (event.key === 'Escape' && event.type === 'keydown' && (gesture.marquee || gesture.groupItems || gesture.trim)) {
            event.preventDefault();
            cancelGesture();
            return;
        }
        if (gesture.marquee || event.key !== 'Shift' || gesture.shift === event.shiftKey) return;
        gesture.shift = event.shiftKey;
        if (clock) updatePointer();
    }

    function cancelGesture() {
        if (!gesture) return;
        const pointerId = gesture.id;
        canceledPointer = pointerId;
        void finish(false);
        if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
    }

    async function stop(event, commit = false) {
        if (event.pointerId !== gesture?.id || gesture.releasing) return;
        event.stopPropagation();
        if (commit && clock) {
            move(event);
            if (!gesture.groupItems || gesture.moved || !gesture.dragging) updatePointer();
            if (gesture.search) {
                gesture.releasing = true;
                return;
            }
        }
        await finish(commit);
    }

    async function finish(commit) {
        const { item: original, marker, marquee, hits, groupItems, dragging, original: originalGroup } = gesture;
        const target = dragPreview;
        const initial = gesture.trim;
        let saved = false;
        const playhead = gesture.playhead;
        gesture = undefined;
        snapGuide = null;
        durationFeedback = null;
        selectionRectangle = null;
        cancelAnimationFrame(autoscroll);
        try {
            if (marquee) {
                if (commit) onSelectEvents(hits ?? []);
                else onSelectionPreview(null);
            } else if (commit && groupItems && dragging) {
                if (target?.group) await onMoveGroup(target.group.changes, original.id, playhead,
                    originalGroup.allEvents, originalGroup.clock, originalGroup.voiceoverDurations, target.group.clock);
            } else if (commit && original) {
                if (!target) {
                    if (marker) onSelectMarker(original, false);
                    else onSelect(original);
                }
                else if (marker) await onMoveMarker(original, target.frame);
                else if (target.retimeEdit) saved = await onResize(original, target.retimeEdit, playhead);
                else if (target.durationFrames !== undefined) await onResize(original, { frame: target.frame, durationFrames: target.durationFrames,
                    ...(target.retimeOffset !== undefined ? { retimeOffset: target.retimeOffset || undefined } : {}) }, playhead);
                else await onMove(original, target.frame, target.retimeOffset, playhead);
            }
        } finally {
            if (initial && saved) scale = committedScale(timelineWidth, width);
            dragPreview = null;
            dragHead = null;
            if (target) onMovePreview(null);
            if (initial && dragging && !saved) {
                await tick();
                if (viewport) {
                    viewport.scrollLeft = initial.left;
                    viewport.scrollTop = initial.top;
                    readScroll();
                }
            }
        }
    }

    function deselectFromBackground(event) {
        if (event.button !== 0 || event.target.closest('button, .ruler')) return;
        const rect = ruler.getBoundingClientRect();
        const target = clock?.anchorAt((event.clientX - rect.left) / rect.width * clock.duration).frame;
        const cut = clock?.expandedCutId && allEvents.find(({ id }) => id === clock.expandedCutId);
        if (!cut || target < cut.frame || target >= cut.frame + cut.durationFrames) onDeselect();
    }
</script>

<svelte:window onkeydown={updateShift} onkeyup={updateShift} onblur={() => {
    if (gesture?.marquee || gesture?.groupItems || gesture?.trim) cancelGesture();
    releaseSnap();
}} />

<EditorPanel title={text.timeline}>
    {#snippet actions()}
        <div class="zoom" role="group" aria-label={text.timelineTools}>
            <button type="button" class="button secondary mode" aria-pressed={snapping} disabled={!clock}
                aria-label={text.snapMode} title={shortcutTitle(text.snapMode, 'toggleSnap', platform, shortcuts)}
                aria-keyshortcuts={shortcutAria('toggleSnap', platform, shortcuts)} onclick={onToggleSnap}>
                <ActionIcon type="magnet" />
            </button>
            <span class="tool-divider" aria-hidden="true"></span>
            <button type="button" class="button secondary mode" aria-pressed={markers.some((marker) => marker.frame === frame)} disabled={!clock || busy || !canAddMarker}
                aria-label={text.timelineMarker} title={shortcutTitle(text.timelineMarker, 'toggleMarker', platform, shortcuts)}
                aria-keyshortcuts={shortcutAria('toggleMarker', platform, shortcuts)} onclick={onToggleMarker}>
                <ActionIcon type="marker" />
            </button>
            <button type="button" class="button secondary mode" disabled={!markers.length || busy}
                aria-label={text.clearTimelineMarkers} title={text.clearTimelineMarkers} onclick={onClearMarkers}>
                <ActionIcon type="trash" />
            </button>
            <button type="button" class="button secondary mode" disabled={!canScanScenes || busy}
                aria-label={text.sceneScan.title} title={text.sceneScan.title} onclick={onScanScenes}>
                <ActionIcon type="scene-scan" />
            </button>
            <span class="tool-divider" aria-hidden="true"></span>
            <button type="button" class="button secondary" disabled={!clock || scale <= 1}
                aria-label={text.zoomOut} title={shortcutTitle(text.zoomOut, 'zoomOut', platform, shortcuts)}
                aria-keyshortcuts={shortcutAria('zoomOut', platform, shortcuts)}
                onclick={() => zoom('zoomOut')}>−</button>
            <button type="button" class="button secondary" disabled={!clock || scale >= 32}
                aria-label={text.zoomIn} title={shortcutTitle(text.zoomIn, 'zoomIn', platform, shortcuts)}
                aria-keyshortcuts={shortcutAria('zoomIn', platform, shortcuts)}
                onclick={() => zoom('zoomIn')}>+</button>
            <button type="button" class="button secondary" disabled={!clock || scale === 1}
                title={shortcutTitle(text.zoomFit, 'zoomFit', platform, shortcuts)}
                aria-keyshortcuts={shortcutAria('zoomFit', platform, shortcuts)}
                onclick={() => zoom('zoomFit')}>{text.zoomFitShort}</button>
        </div>
    {/snippet}
    <div class="timeline-viewport" class:scrubbing={gesture && !gesture.item && !gesture.marquee} role="group" aria-label={text.timeline}
        bind:this={viewport} onscroll={readScroll}
        onpointerdown={startSelection} onpointermove={move} onpointerup={(event) => {
            if (event.pointerId === canceledPointer) {
                canceledPointer = undefined;
                return;
            }
            if (!gesture) deselectFromBackground(event);
            void stop(event, true);
        }} onpointercancel={stop} onlostpointercapture={stop}>
        <div class="timeline" style:--recording-height={`${cutLayout.height}px`} style:--event-height={`${eventLaneHeight}px`}
            style:--diamond-marker-width={`${diamondMarkerWidth}px`} style:--cut-row-height={`${cutRowHeight}px`}
            style:padding-right={`${scrollSpace}px`} style:--track-gap={`${trackGap}px`} style:width={width ? `${timelineWidth + gutter}px` : '100%'}>
            <div class="time-strip">
                <span class="time-label">{timeLabel}</span>
                <div class="ruler-area">
                  <div class="ruler" bind:this={ruler} class:interactive={clock}
                    role="slider" tabindex={clock ? 0 : -1} aria-label={timeLabel}
                    aria-disabled={!clock} aria-valuemin="0" aria-valuemax={clock ? (layoutClock.picture?.duration ?? layoutClock.count) - 1 : 0}
                    aria-valuenow={layoutClock?.picture ? Math.round(previewPosition * layoutClock.picture.duration) : headFrame} aria-valuetext={headTime}
                    onpointerdown={start}>
                    <div class="ruler-ticks" aria-hidden="true">
                        {#each ticks as tick (tick.time)}
                            <span class="tick" class:second={tick.second} class:major={tick.label}
                                style:left={`${tick.time / layoutClock.duration * 100}%`}>{tick.label}</span>
                        {/each}
                        {#if !clock}<span class="tick major">00:00</span>{/if}
                    </div>
                    {#if clock}
                        <span class="playhead-handle" aria-hidden="true" style:left={`${previewPosition * 100}%`}></span>
                    {/if}
                  </div>
                  {#if visibleMarkers.length}
                    <div class="ruler-marker-layer" role="group" aria-label={text.markerTrack}>
                      <div class="ruler-marker-track">
                        {#each visibleMarkers as marker (marker.id)}
                            {@const moving = positionPreview?.id === marker.id}
                            {@const picked = moving || selectedMarker?.id === marker.id}
                            {@const markerFrame = moving ? positionPreview.frame : marker.frame}
                            {@const position = layoutClock.position(marker.frame) / layoutClock.duration}
                            {@const note = marker.note.trim()}
                            {@const label = `${text.markerTitle} · ${text.eventFrame(markerFrame + 1)}${note ? ` · ${note}` : ''}`}
                            <button type="button" class="ruler-marker" class:highlighted={marker.highlighted}
                                aria-pressed={picked} title={label} aria-label={label}
                                style:left={`${(moving ? itemPosition : position) * 100}%`}
                                onpointerdown={(event) => startItem(event, marker, position, true)}
                                onclick={(event) => { if (event.detail === 0) onSelectMarker(marker); }}>
                                <svg viewBox="0 0 20 20" aria-hidden="true">
                                    <path d="M5 2.5h10a1.5 1.5 0 0 1 1.5 1.5v9a1.6 1.6 0 0 1-.7 1.3l-5 3.2a1.5 1.5 0 0 1-1.6 0l-5-3.2a1.6 1.6 0 0 1-.7-1.3V4A1.5 1.5 0 0 1 5 2.5Z" />
                                    {#if note}<path class="note-lines" d="M7.5 7h5m-5 3h3" />{/if}
                                </svg>
                            </button>
                        {/each}
                      </div>
                    </div>
                  {/if}
                </div>
            </div>
            <div class="track-labels" bind:this={labels}>
                {#each orderedTracks as group (group.track)}
                    {#if group.track === 'recording'}
                        <span class="track-label" data-track-height="recordingTrackHeight" title={text.resizeRecordingTrack}
                            style:height="var(--recording-height)">{text.recording}</span>
                    {:else}
                        <span class="track-label" data-track-height="eventLaneHeight" title={text.resizeEventTracks}
                            style:height={`${group.lanes * eventLaneHeight + 4}px`}>{text.eventTracks[group.track]}</span>
                    {/if}
                {/each}
            </div>
            <div class="timeline-content" bind:this={content}>
                {#each orderedTracks as group (group.track)}
                    {#if group.track === 'recording'}
                        <div class="track recording-track" class:has-clip={clip}>
                            {#if sources && clock}
                                {#each sources as source (source.clipKey)}
                                    {@const film = filmstrip(source, layoutClock)}
                                    {@const left = film.start / layoutClock.duration * timelineWidth}
                                    {@const span = film.duration / layoutClock.duration * timelineWidth}
                                    {#if span > 0}
                                        <div class="recording-clip" style:left={`${left}px`} style:width={`${span}px`} title={source.name}>
                                            {#if source.raster && left < scrollLeft + width && left + span > scrollLeft}
                                                <SourceThumbnails url={source.media.url} clock={film} pixels={span}
                                                    scrollLeft={Math.max(0, scrollLeft - left)} {width}
                                                    rowHeight={cutLayout.height} display={source.raster} />
                                            {/if}
                                            <span>{source.name}</span>
                                        </div>
                                    {/if}
                                {/each}
                            {:else if media && clock && display}
                                <SourceThumbnails url={media.url} clock={layoutClock} pixels={timelineWidth} {scrollLeft} {width}
                                    rowHeight={cutLayout.height} {display} />
                            {/if}
                            {#each retimes as event (event.id)}
                                {@const start = layoutClock.eventPosition(event)}
                                {@const length = layoutClock.eventEnd(event) - start}
                                {@const appearance = eventAppearance(event)}
                                {@const picked = positionPreview ? positionPreview.id === event.id : selectedIds.has(event.id)}
                                {@const collapsed = isCut(event) && layoutClock.expandedCutId !== event.id}
                                {@const stack = collapsed ? cutLayout.stacks.get(event.id) ?? 0 : 0}
                                {@const label = `${text.eventTypes[appearance]} · ${isSpeedChange(event) ? `${event.speed}% · ` : ''}${text.eventFrame(event.frame + 1)}${length > 0 ? ` · ${text.durationValue(length)}` : ''}`}
                                <button type="button" class="event-marker retime-region" data-type={appearance} class:cut-diamond={collapsed}
                                    data-timeline-event={event.id} class:chosen={picked} aria-pressed={picked}
                                    style:left={collapsed ? `clamp(0px, ${start / layoutClock.duration * 100}% - var(--diamond-marker-width) / 2, 100% - var(--diamond-marker-width))` : `${start / layoutClock.duration * 100}%`}
                                    style:width={collapsed ? 'var(--diamond-marker-width)' : `${length / layoutClock.duration * 100}%`}
                                    style:--cut-stack={stack}
                                    title={label} aria-label={label}
                                    onpointerdown={(pointer) => startItem(pointer, event, start / layoutClock.duration)}
                                    onclick={(pointer) => { if (pointer.detail === 0) onSelect(event); }}>
                                    {#if collapsed}<span class="click-diamond" aria-hidden="true"></span>{/if}
                                    <span class="retime-badge" aria-hidden="true">
                                        <EventIcon type={appearance} size={14} />
                                        {#if isSpeedChange(event)}<span class="retime-percentage">{event.speed}%</span>{/if}
                                    </span>
                                    {#if !collapsed && !(picked && selectedIds.size > 1)}
                                        {#if hasSourceRange(event)}
                                            <span class="duration-handle" data-edge="start" aria-hidden="true" title={text.resizeStart}></span>
                                        {/if}
                                        <span class="duration-handle" data-edge="end" aria-hidden="true" title={text.resizeEnd}></span>
                                    {/if}
                                </button>
                            {/each}
                        </div>
                    {:else}
                        <div class="track marker-track" data-track={group.track} role="group" aria-label={text.eventTracks[group.track] ?? group.track}
                            style:min-height={`${group.lanes * eventLaneHeight + 4}px`}>
                            {#each group.markers as marker (marker.event.id)}
                                {@const moving = positionPreview?.id === marker.event.id}
                                {@const picked = positionPreview && !groupDraft ? moving : selectedIds.has(marker.event.id)}
                                {@const appearance = eventAppearance(marker.event)}
                                {@const durationBlock = appearance === 'zoom' || appearance === 'voiceover'}
                                {@const voiceDuration = marker.voiceoverDuration}
                                {@const previewEvent = moving && !draftRetime ? { ...marker.event, ...positionPreview } : null}
                                {@const previewStart = previewEvent && durationBlock ? clock.eventPosition(previewEvent) : null}
                                {@const markerPosition = previewStart !== null ? previewStart / layoutClock.duration
                                    : previewEvent ? itemPosition : marker.position}
                                {@const span = previewStart === null ? marker.span : Math.max(0,
                                    (eventEndTime(previewEvent, clock, previewStart, voiceDuration) / layoutClock.duration - markerPosition) * timelineWidth)}
                                {@const box = markerBox(markerPosition, span, timelineWidth, appearance, marker.compactStart, marker.compactEnd)}
                                {@const warning = warnings.get(marker.event.id)}
                                {@const invalid = Boolean(warning)}
                                {@const details = voiceDuration ? ` · ${text.durationValue(voiceDuration)}` : ''}
                                {@const label = `${eventLabel(marker.event, text)} · ${text.eventFrame((moving ? positionPreview.frame : marker.event.frame) + 1)}${details}${warning ? ` · ${warning}` : ''}`}
                                <button type="button" class="event-marker" data-timeline-event={marker.event.id}
                                    data-type={appearance} class:chosen={picked} class:invalid
                                    style:left={durationBlock ? `${box.left / timelineWidth * 100}%` : `${box.left}px`}
                                    style:width={durationBlock ? `${box.width / timelineWidth * 100}%` : `${box.width}px`}
                                    style:top={`${marker.lane * eventLaneHeight + 2}px`} title={label} aria-label={label}
                                    aria-pressed={picked}
                                    onpointerdown={(event) => startItem(event, marker.event, marker.position)}
                                    onclick={(event) => { if (event.detail === 0) onSelect(marker.event); }}>
                                    {#if appearance === 'click'}<span class="click-diamond"></span>{/if}
                                    <span class="marker-icon"><EventIcon type={appearance === 'click' ? 'pointer' : appearance}
                                        size={appearance === 'click' ? 14 : 16} /></span>
                                    {#if invalid}<span class="voice-alert" aria-hidden="true">!</span>{/if}
                                    {#if !(picked && selectedIds.size > 1) && hasSourceRange(marker.event)}
                                        <span class="duration-handle" data-edge="start" aria-hidden="true" title={text.resizeStart}></span>
                                        <span class="duration-handle" data-edge="end" aria-hidden="true" title={text.resizeEnd}></span>
                                    {/if}
                                </button>
                            {/each}
                        </div>
                    {/if}
                {/each}
                {#if clock}
                    {#if selectionRectangle}
                        <div class="selection-rectangle" aria-hidden="true"
                            style:left={`${selectionRectangle.left}px`} style:top={`${selectionRectangle.top}px`}
                            style:width={`${selectionRectangle.width}px`} style:height={`${selectionRectangle.height}px`}></div>
                    {/if}
                    {#if snapGuide !== null}
                        <div class="snap-guide" aria-hidden="true" style:left={`${snapGuide / layoutClock.duration * 100}%`}></div>
                    {/if}
                    <div class="second-lines" aria-hidden="true">
                        {#each secondTicks as tick (tick.time)}
                            <span style:left={`${tick.time / layoutClock.duration * 100}%`}></span>
                        {/each}
                    </div>
                    <div class="playhead" aria-hidden="true" style:left={`${position * 100}%`}
                        style:transform={headPreview ? `translateX(${(previewPosition - position) * timelineWidth}px)` : undefined}></div>
                {/if}
            </div>
        </div>
    </div>
</EditorPanel>

{#if durationFeedback}
    <output class="drag-value duration-feedback" aria-hidden="true"
        style:left={`${durationFeedback.left}px`} style:top={`${durationFeedback.top}px`}>
        {text.durationValue(durationFeedback.seconds)}
    </output>
{/if}

<style>
    .duration-feedback { position: fixed; z-index: 3; white-space: nowrap; font-size: 12px; font-weight: 650; }
    .zoom { display: flex; align-items: center; gap: 4px; }
    .zoom .button { min-height: 27px; min-width: 29px; padding: 2px 7px; font-size: 12px; }
    .zoom .mode { padding-inline: 5px; }
    .zoom .mode[aria-pressed='true'] { color: var(--accent-text); border-color: var(--accent-text); background: var(--selection); }
    .tool-divider { height: 23px; margin-inline: 3px; border-inline-start: 1px solid var(--border-strong); }
    .timeline {
        box-sizing: content-box;
        --scrub-cursor: ew-resize;
        --ruler-height: 50px;
        --row-gap: 6px;
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        grid-template-rows: max-content 1fr;
        min-height: 100%;
        gap: var(--row-gap) var(--track-gap);
        font-size: 12px;
    }
    .time-strip {
        position: sticky;
        inset-block-start: 0;
        z-index: 5;
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: subgrid;
        min-height: var(--ruler-height);
        background: var(--surface);
        box-shadow: 0 var(--row-gap) var(--surface);
    }
    .track-labels, .timeline-content { display: grid; grid-auto-rows: max-content; gap: var(--row-gap); align-content: start; min-width: 0; }
    .track-labels, .time-label { position: sticky; inset-inline-start: 0; background: var(--surface); box-shadow: var(--track-gap) 0 var(--surface); }
    .track-labels { z-index: 4; }
    .track-label, .track { display: flex; align-items: center; border: 1px solid var(--border); border-radius: 6px; background: var(--canvas); }
    .time-label, .track-label { padding-inline: 8px; }
    .time-label { z-index: 1; display: flex; align-items: center; color: var(--muted); }
    .timeline-viewport { height: 100%; overflow: auto; overscroll-behavior: contain; }
    .timeline-content { position: relative; isolation: isolate; touch-action: none; user-select: none; }
    .selection-rectangle {
        position: absolute;
        z-index: 4;
        border: 1px solid var(--timeline-selection-border);
        background: var(--timeline-selection-fill);
        pointer-events: none;
    }
    .ruler-area { position: relative; min-width: 0; }
    .ruler {
        position: relative;
        min-width: 0;
        height: 100%;
        border-bottom: 1px solid var(--border-strong);
        font-variant-numeric: tabular-nums;
        touch-action: none;
        user-select: none;
    }
    .ruler.interactive { cursor: crosshair; }
    .playhead-handle, .timeline-viewport.scrubbing, .scrubbing .ruler.interactive { cursor: var(--scrub-cursor); }
    .playhead-handle { position: absolute; inset-block: 0; width: 14px; transform: translateX(-50%); }
    .playhead-handle::before, .playhead-handle::after { position: absolute; pointer-events: none; content: ''; }
    .playhead-handle::before {
        left: 50%;
        transform: translateX(-50%);
        bottom: 4px;
        border: 6px solid transparent;
        border-top: 8px solid var(--accent-text);
        border-bottom: 0;
    }
    .playhead-handle::after {
        left: 50%;
        transform: translateX(-50%);
        bottom: calc(-1px - var(--row-gap));
        width: 2px;
        height: calc(12px + var(--row-gap));
        background: var(--accent-text);
    }
    .ruler:focus-visible { outline: none; border-bottom-color: var(--accent-text); }
    .ruler-ticks { position: absolute; inset: 22px 0 0; overflow: hidden; pointer-events: none; }
    .ruler-marker-layer {
        position: absolute;
        z-index: 2;
        inset: -4px 0 auto -12px;
        height: 30px;
        overflow: clip;
        pointer-events: none;
    }
    .ruler-marker-track { position: absolute; inset: 4px 0 4px 12px; }
    .ruler-marker {
        position: absolute;
        top: 0;
        display: grid;
        place-items: center;
        width: 22px;
        height: 22px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: 6px;
        transform: translateX(-50%);
        background: transparent;
        color: var(--accent-text);
        cursor: var(--scrub-cursor);
        pointer-events: auto;
        touch-action: none;
    }
    .ruler-marker.highlighted { color: var(--warning-text); }
    .ruler-marker:hover, .ruler-marker:focus-visible { z-index: 1; background: var(--selection); }
    .ruler-marker[aria-pressed='true'] { z-index: 2; border-color: currentColor; background: var(--selection); }
    .ruler-marker svg { width: 18px; height: 18px; fill: currentColor; }
    .ruler-marker .note-lines { fill: none; stroke: var(--canvas); stroke-width: 1.5; stroke-linecap: round; }
    .tick { position: absolute; inset-block: 0; padding-inline-start: 4px; white-space: nowrap; color: var(--muted); pointer-events: none; }
    .tick::after { position: absolute; bottom: 0; left: 0; height: 4px; border-left: 1px solid var(--border-strong); content: ''; }
    .tick.second::after { height: 7px; }
    .tick.major::after { height: 9px; }
    .second-lines { position: absolute; inset: 0; z-index: 2; overflow: hidden; pointer-events: none; }
    .second-lines span { position: absolute; inset-block: 0; width: 1px; background: var(--timeline-second-line); }
    .snap-guide { position: absolute; inset-block: 0; z-index: 3; border-inline-start: 1px dashed var(--accent-text); pointer-events: none; }
    .track { min-width: 0; }
    .recording-track { position: relative; overflow: hidden; height: var(--recording-height); }
    .recording-clip {
        position: absolute;
        height: 100%;
        border-inline-start: 1px solid var(--border-strong);
        background: var(--canvas);
        overflow: hidden;
        pointer-events: none;
    }
    .recording-clip > span {
        position: absolute;
        inset: 3px auto auto 5px;
        max-width: calc(100% - 10px);
        padding: 2px 5px;
        border-radius: 3px;
        background: var(--canvas);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 11px;
    }
    .has-clip { border-color: var(--accent-text); background-color: var(--selection); }
    .marker-track { display: block; position: relative; overflow: hidden; }
    .marker-track:is([data-track='clicks'], [data-track='zooms'], [data-track='voiceovers']) {
        border-inline: 0;
        box-shadow: inset 1px 0 var(--border), inset -1px 0 var(--border);
    }
    .event-marker {
        position: absolute;
        display: grid;
        place-items: center;
        height: 20px;
        padding: 0;
        border: 0;
        border-radius: 0;
        background: color-mix(in srgb, currentColor 50%, transparent);
        box-shadow: inset 0 0 0 1px currentColor;
        color: var(--event-color, var(--accent-text));
        cursor: var(--scrub-cursor);
        touch-action: none;
    }
    .marker-track .event-marker { margin-top: calc((var(--event-height) - 20px) / 2); }
    .event-marker.chosen { background: currentColor; z-index: 1; }
    .event-marker.invalid { color: var(--error-text); }
    .event-marker:focus-visible { outline: 1px solid var(--text); outline-offset: -2px; }
    .voice-alert { position: absolute; inset: 0; margin: auto; z-index: 1; display: grid; place-items: center;
        width: 16px; height: 16px; border-radius: 50%; background: var(--error-text); color: var(--surface);
        font-size: 12px; font-weight: 750; line-height: 1; pointer-events: none; }
    .marker-icon, .retime-badge { color: var(--canvas); pointer-events: none; }
    .marker-icon { display: grid; place-items: center; max-width: 100%; overflow: hidden; }
    .event-marker.invalid[data-type='voiceover'] .marker-icon { transform: translateX(-15px); }
    .event-marker[data-type='click'] { height: 24px; background: transparent; box-shadow: none; }
    .marker-track .event-marker[data-type='click'] { margin-top: calc((var(--event-height) - 24px) / 2); }
    .click-diamond {
        position: absolute; width: 16px; height: 16px; transform: rotate(45deg);
        border: 1px solid currentColor; background: color-mix(in srgb, currentColor 70%, transparent);
        pointer-events: none;
    }
    .chosen .click-diamond { background: currentColor; }
    .event-marker[data-type='click']:is(:hover, .chosen) .click-diamond { outline: 1px solid currentColor; }
    .retime-region {
        z-index: 1; bottom: 1px; height: min(24px, calc(var(--recording-height) / 3));
        min-width: 1px; overflow: hidden; background: color-mix(in srgb, currentColor 75%, transparent);
        container-type: inline-size;
    }
    .retime-region.chosen { z-index: 2; }
    .retime-region.cut-diamond {
        overflow: visible; height: var(--cut-row-height); bottom: calc(var(--cut-row-height) * var(--cut-stack)); z-index: 3;
        background: transparent; box-shadow: none;
    }
    .cut-diamond .retime-badge { position: relative; }
    .cut-diamond:is(:hover, :focus-visible) .click-diamond { background: currentColor; }
    .retime-badge {
        display: none; align-items: center; justify-content: center; gap: 3px;
        height: 100%; white-space: nowrap; font-size: 11px; font-weight: 700;
    }
    .retime-percentage { display: none; }
    @container (min-width: 14px) { .retime-badge { display: flex; } }
    @container (min-width: 61px) { .retime-percentage { display: inline; } }
    .duration-handle {
        position: absolute;
        inset-block: 0;
        width: min(12px, 30%);
        cursor: ew-resize;
    }
    .duration-handle[data-edge='start'] { left: 0; }
    .duration-handle[data-edge='end'] { right: 0; }
    .event-marker:is(:hover, .chosen, :focus-visible) .duration-handle {
        background: color-mix(in srgb, var(--canvas) 34%, transparent);
    }
    .playhead { position: absolute; inset-block: 0; width: 2px; z-index: 3; translate: -50%; background: var(--accent-text); pointer-events: none; }
    @media (max-height: 520px) {
        .zoom .button { min-height: 23px; }
        .timeline { --ruler-height: 23px; --row-gap: 3px; }
    }
</style>
