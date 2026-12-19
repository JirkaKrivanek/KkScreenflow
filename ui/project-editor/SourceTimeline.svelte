<script>
    import { onMount, tick, untrack } from 'svelte';
    import EditorPanel from './EditorPanel.svelte';
    import SourceThumbnails from './SourceThumbnails.svelte';
    import { draggedPlayheadAnchor, formatFrameDuration, formatFrameTime, rulerTicks, trimSourceRange } from './source-time.mjs';
    import { eventTracks, eventLabel, eventAppearance, markerBox, voiceoverSpan } from './event-layout.mjs';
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
    import { nearestBoundary, pickSnap, sourceSnapPoints, snapPointsWithPlayhead } from './timeline-snapping.mjs';
    import { createGroupPlacement, eventTimeRange } from './group-placement.mjs';

    const { shiftedFrame, hasSourceRange, sourceRangeLimits, canOffsetEvent } = projectEvents;
    const { isZoom } = zoomEvents;
    const { isRetime, isFreeze, isSpeedChange } = retimeEvent;
    const { shiftedMarkerFrame } = projectMarkers;

    let {
        clip, media, display, clock, frame, text, platform, shortcuts, onSeek, events, allEvents, makeRetimeClock, selectedIds, onSelect, onDeselect, onMove, onResize, busy,
        onSelectEvents, onSelectionPreview, onMoveGroup, canMoveRetimedGroup,
        onDragStart, onMovePreview, warnings, voiceoverDurations, crossesVoiceoverBoundary, markers, snapping, onToggleMarker, onClearMarkers, onToggleSnap,
        trimActions, onTrim, editorLayout, onTrackHeights, canScanScenes, onScanScenes, selectedMarker, onSelectMarker, onMoveMarker, retimeOffset = 0,
        initialView, onRestorePlayhead, onSaveView,
    } = $props();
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
    let position = $derived(clock ? clock.position(frame, retimeOffset) / clock.duration : 0);
    let timelineWidth = $derived(width * scale);
    const { trackHeight, trackHeights } = layoutConfig;
    const recordingTrackHeight = $derived(trackHeight('recordingTrackHeight', editorLayout.recordingTrackHeight));
    const eventLaneHeight = $derived(trackHeight('eventLaneHeight', editorLayout.eventLaneHeight));
    let ticks = $derived(clock && timelineWidth ? rulerTicks(clock.duration, timelineWidth,
        (scrollLeft - 70) / timelineWidth * clock.duration, (scrollLeft + width + 70) / timelineWidth * clock.duration) : []);
    let secondTicks = $derived(ticks.filter((tick) => tick.second));
    const timeLabel = $derived(clock?.picture ? text.outputTime : text.sourceTime);
    const visibleMarkers = $derived(clock ? markers.filter(({ frame }) => frame < clock.count) : []);
    const snapPoints = $derived(sourceSnapPoints(clock, visibleMarkers, events, voiceoverDurations));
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
    const layoutClock = $derived(draftClock ? { ...draftClock, duration: clock.duration } : clock);
    const layoutEvents = $derived(groupDraft ? events.map((event) => groupDraft.moved.get(event.id) ?? event) : draftRetime
        ? events.map((event) => event.id === draftRetime.id ? { ...event, ...draftRetime.retimeEdit } : event) : events);
    const tracks = $derived(eventTracks(layoutEvents, layoutClock, timelineWidth, voiceoverDurations));
    const retimes = $derived(layoutClock?.picture ? layoutEvents.filter((event) => layoutClock.picture.ranges.has(event.id)) : []);
    let positionPreview = $derived(groupDraft ? null : dragPreview ?? keyboardPreview);
    let itemPosition = $derived(clock && positionPreview ? clock.position(positionPreview.frame, positionPreview.retimeOffset) / clock.duration : 0);
    let headPreview = $derived(dragHead ?? keyboardPreview);
    let headFrame = $derived(headPreview?.frame ?? frame);
    let previewPosition = $derived(clock ? (draftClock ?? clock).position(headFrame, headPreview?.retimeOffset ?? (headPreview ? 0 : retimeOffset)) / clock.duration : 0);
    let headTime = $derived(clock?.picture ? formatFrameDuration(previewPosition * clock.duration, clock.fps) || '00:00.000'
        : formatFrameTime(clock, headFrame));
    let autoscroll;
    let wheelResize;

    $effect(() => {
        if (!clock || !width || restoringView) return;
        restoringView = true;
        void restoreView(initialView);
    });

    $effect(() => {
        if (!viewRestored || !clock || !timelineWidth) return;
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

    export function saveView() {
        if (viewRestored && clock && timelineWidth && viewport) {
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

    function fitRetimeBadge(badge) {
        const region = badge.parentElement;
        const update = () => {
            const { width, height } = badge.getBoundingClientRect();
            badge.toggleAttribute('data-fits', width <= region.clientWidth && height <= region.clientHeight);
        };
        const observer = new ResizeObserver(update);
        observer.observe(region);
        observer.observe(badge);
        update();
        return { destroy: () => observer.disconnect() };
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
        if (!clock || !viewport) return;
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
        const bounds = ruler.getBoundingClientRect();
        const x = gesture.x - gesture.offset;
        const fraction = Math.min(1, Math.max(0, (x - bounds.left) / bounds.width));
        return fraction * clock.duration;
    }

    function snap(anchors, resolve, points = snapPoints) {
        const active = snapping !== Boolean(heldSnapKey);
        // Keep the committed playhead as the target while a drag previews a different playhead position.
        const playhead = gesture.item ? { frame, retimeOffset } : null;
        gesture.snap = active ? pickSnap(snapPointsWithPlayhead(points, clock, playhead), anchors, timelineWidth / clock.duration,
            gesture.snap, gesture.item?.id, resolve) : null;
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
        const durationFrames = hasSourceRange(event) ? event.durationFrames : 0;
        if (durationFrames) {
            const start = clock.nearestFrame(time);
            const duration = clock.boundary(start + durationFrames) - clock.position(start);
            anchors.push({ edge: 'end', time: time + duration });
        } else if (voiceDuration) {
            anchors.push({ edge: 'end', time: time + voiceDuration });
        }
        return snap(anchors, (edge, target, point) => {
            const anchor = clock.nearestAnchor(edge === 'start' || durationFrames ? target : target - voiceDuration);
            const frame = edge === 'end' && durationFrames ? nearestBoundary(clock, target) - durationFrames : anchor.frame;
            if (moveTarget(frame) !== frame || (edge === 'end' && voiceDuration && target < voiceDuration)) return null;
            const offset = !gesture.marker && canOffsetEvent(event) ? anchor.retimeOffset : 0;
            if (point.playhead) {
                const start = clock.position(frame, offset);
                const boundary = edge === 'start' ? start : durationFrames ? clock.boundary(frame + durationFrames) : start + voiceDuration;
                const tolerance = edge === 'end' && voiceDuration ? .51 / clock.fps : 1e-8;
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

    function updateRetime(time) {
        const { item, edge, shift } = gesture;
        if (!Object.hasOwn(gesture, 'base')) {
            const others = allEvents.filter((event) => event.id !== item.id);
            gesture.base = makeRetimeClock(others);
            if (!gesture.base) return;
            gesture.gaps = createRetimePlacement(gesture.base, others, item);
            gesture.snapPoints = sourceSnapPoints(gesture.base, visibleMarkers, events.filter((event) => event.id !== item.id), voiceoverDurations);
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
            const placement = placeRetime(gesture.gaps, position, item, gesture.gap, 3 * clock.duration / timelineWidth);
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
        if (previous && Object.keys(edit).every((key) => previous[key] === edit[key])) return;
        dragPreview = { id: item.id, frame: next.frame, retimeEdit: edit, clock: proposed };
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
            : placeZoom(axis, gesture.gaps, item, target, 'start', gesture.gap, 3 * clock.duration / timelineWidth);
        if (!placement) return;
        gesture.gap = placement.gap;
        const anchors = edge ? [{ edge, time }] : [{ edge: 'start', time }, { edge: 'end', time: time + end - start }];
        const snapped = snap(anchors, (side, point) => {
            const result = edge ? trimZoom(axis, item, side, point) : placeZoom(axis, [placement.gap], item, point, side);
            return result && Math.abs(result.boundary - point) <= .51 / clock.fps ? result.edit : null;
        });
        const edit = snapped ?? placement.edit;
        if (dragPreview?.frame !== edit.frame || dragPreview?.retimeOffset !== edit.retimeOffset
            || dragPreview?.durationFrames !== edit.durationFrames) previewItem(edit);
        if (edge) {
            const proposed = { ...item, ...edit };
            durationFeedback = {
                left: Math.max(4, Math.min(window.innerWidth - 104, gesture.x + 12)), top: Math.max(4, gesture.y - 32),
                seconds: clock.eventEnd(proposed) - clock.eventPosition(proposed),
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
        const pixelTime = clock.duration / timelineWidth;
        const anchors = [{ edge: 'start', time }];
        if (end > start) anchors.push({ edge: 'end', time: time + end - start });
        const snapped = snap(anchors, (edge, point) => group.exact(point, edge), gesture.snapPoints);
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
                updateRetime(time);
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
        if (event.key === 'Escape' && event.type === 'keydown' && (gesture.marquee || gesture.groupItems)) {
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
                    originalGroup.allEvents, originalGroup.clock, originalGroup.voiceoverDurations);
            } else if (commit && original) {
                if (!target) {
                    if (marker) onSelectMarker(original, false);
                    else onSelect(original);
                }
                else if (marker) await onMoveMarker(original, target.frame);
                else if (target.retimeEdit) await onResize(original, target.retimeEdit, playhead);
                else if (target.durationFrames !== undefined) await onResize(original, { frame: target.frame, durationFrames: target.durationFrames,
                    ...(target.retimeOffset !== undefined ? { retimeOffset: target.retimeOffset || undefined } : {}) }, playhead);
                else await onMove(original, target.frame, target.retimeOffset, playhead);
            }
        } finally {
            dragPreview = null;
            dragHead = null;
            if (target) onMovePreview(null);
        }
    }

    function deselectFromBackground(event) {
        if (event.button === 0 && !event.target.closest('button, .ruler')) onDeselect();
    }
</script>

<svelte:window onkeydown={updateShift} onkeyup={updateShift} onblur={() => {
    if (gesture?.marquee || gesture?.groupItems) cancelGesture();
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
            {#each ['start', 'reset', 'end'] as side}
                {@const label = text.trim[side]}
                <span class="trim-tool" title={side !== 'reset' && trimActions.blocked ? text.trim.blocked : label}>
                    <button type="button" class="button secondary mode" disabled={busy || !trimActions[side]}
                        aria-label={label} onclick={() => onTrim(side)}>
                        <ActionIcon type={`trim-${side}`} />
                    </button>
                </span>
            {/each}
            <span class="tool-divider" aria-hidden="true"></span>
            <button type="button" class="button secondary mode" aria-pressed={markers.some((marker) => marker.frame === frame)} disabled={!clock || busy}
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
        <div class="timeline" style:--recording-height={`${recordingTrackHeight}px`} style:--event-height={`${eventLaneHeight}px`}
            style:--track-gap={`${trackGap}px`} style:width={width ? `${timelineWidth + gutter}px` : '100%'}>
            <div class="time-strip">
                <span class="time-label">{timeLabel}</span>
                <div class="ruler-area">
                  <div class="ruler" bind:this={ruler} class:interactive={clock}
                    role="slider" tabindex={clock ? 0 : -1} aria-label={timeLabel}
                    aria-disabled={!clock} aria-valuemin="0" aria-valuemax={clock ? (clock.picture?.duration ?? clock.count) - 1 : 0}
                    aria-valuenow={clock?.picture ? Math.round(previewPosition * clock.picture.duration) : headFrame} aria-valuetext={headTime}
                    onpointerdown={start}>
                    <div class="ruler-ticks" aria-hidden="true">
                        {#each ticks as tick (tick.time)}
                            <span class="tick" class:second={tick.second} class:major={tick.label}
                                style:left={`${tick.time / clock.duration * 100}%`}>{tick.label}</span>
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
                            {@const position = (groupDraft?.clock ?? clock).position(marker.frame) / clock.duration}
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
                <span class="track-label" data-track-height="recordingTrackHeight" title={text.resizeRecordingTrack}>{text.recording}</span>
                {#if tracks.length}
                    <div class="track-group-labels" data-track-height="eventLaneHeight" title={text.resizeEventTracks}>
                        {#each tracks as group (group.track)}
                            <span class="track-label" style:min-height={`${group.lanes * eventLaneHeight + 4}px`}>
                                {text.eventTracks[group.track] ?? group.track}
                            </span>
                        {/each}
                    </div>
                {/if}
            </div>
            <div class="timeline-content" bind:this={content}>
                <div class="track" class:has-clip={clip}>
                    {#if media && clock && display}
                        <SourceThumbnails url={media.url} {clock} pixels={timelineWidth} {scrollLeft} {width}
                            rowHeight={recordingTrackHeight} {display} />
                    {/if}
                    {#each retimes as event (event.id)}
                        {@const start = layoutClock.eventPosition(event)}
                        {@const length = layoutClock.eventEnd(event) - start}
                        {@const appearance = eventAppearance(event)}
                        <div class="retime-region" data-type={appearance} role="img" aria-label={text.eventTypes[appearance]}
                            style:left={`${start / clock.duration * 100}%`} style:width={`${length / clock.duration * 100}%`}
                            title={`${text.eventTypes[appearance]} · ${isSpeedChange(event) ? `${event.speed}% · ` : ''}${text.durationValue(length)}`}>
                            <span use:fitRetimeBadge><EventIcon type={appearance} size={20} />{#if isSpeedChange(event)}{event.speed}%{/if}</span>
                        </div>
                    {/each}
                </div>
                {#if tracks.length}
                    <div class="track-groups">
                        {#each tracks as group (group.track)}
                            <div class="track marker-track" data-track={group.track} role="group" aria-label={text.eventTracks[group.track] ?? group.track}
                                style:min-height={`${group.lanes * eventLaneHeight + 4}px`}>
                                {#each group.markers as marker (marker.event.id)}
                                    {@const moving = positionPreview?.id === marker.event.id}
                                    {@const picked = positionPreview && !groupDraft ? moving : selectedIds.has(marker.event.id)}
                                    {@const durationDraft = moving ? dragPreview?.durationFrames : undefined}
                                    {@const markerPosition = moving && !draftRetime ? itemPosition : marker.position}
                                    {@const appearance = eventAppearance(marker.event)}
                                    {@const voiceDuration = marker.voiceoverDuration}
                                    {@const span = voiceDuration && moving ? voiceoverSpan(voiceDuration, markerPosition, clock, timelineWidth)
                                        : durationDraft === undefined ? marker.span
                                            : moving && marker.event.type === 'zoom' && clock.retimed
                                                ? voiceoverSpan(durationDraft / clock.fps, markerPosition, clock, timelineWidth)
                                                : (clock.boundary(positionPreview.frame + durationDraft) / clock.duration - markerPosition) * timelineWidth}
                                    {@const voicePosition = moving ? positionPreview : marker.event}
                                    {@const clippedStart = voiceDuration > 0 && !moving && clock.eventPosition(marker.event) < 0}
                                    {@const overflow = groupDraft && voiceDuration
                                        ? groupDraft.clock.eventPosition(marker.event) < 0
                                            || groupDraft.clock.eventPosition(marker.event) + voiceDuration > groupDraft.clock.duration + 1e-8
                                        : crossesVoiceoverBoundary(voicePosition.frame, voicePosition.retimeOffset, voiceDuration)}
                                    {@const clippedEnd = overflow && (!clippedStart
                                        || clock.eventPosition(marker.event) + voiceDuration > clock.duration)}
                                    {@const box = markerBox(markerPosition, span, timelineWidth, appearance, marker.compactStart, marker.compactEnd)}
                                    {@const warning = warnings.get(marker.event.id)}
                                    {@const invalid = overflow || Boolean(warning)}
                                    {@const details = voiceDuration ? ` · ${text.durationValue(voiceDuration)}${overflow ? ` · ${text.voiceoverOutsideTimeline}` : ''}` : ''}
                                    {@const label = `${eventLabel(marker.event, text)} · ${text.eventFrame((moving ? positionPreview.frame : marker.event.frame) + 1)}${details}${warning ? ` · ${warning}` : ''}`}
                                    <button type="button" class="event-marker" data-timeline-event={marker.event.id}
                                        data-type={appearance} class:chosen={picked} class:invalid
                                        class:compact-start={marker.compactStart} class:compact-end={marker.compactEnd}
                                        style:left={`${box.left}px`} style:width={`${box.width}px`}
                                        style:top={`${marker.lane * eventLaneHeight + 2}px`} title={label} aria-label={label}
                                        aria-pressed={picked}
                                        onpointerdown={(event) => startItem(event, marker.event, marker.position)}
                                        onclick={(event) => { if (event.detail === 0) onSelect(marker.event); }}>
                                        {#if span > 0}
                                            <span class="interval-line" class:clippedStart class:clippedEnd aria-hidden="true"
                                                style:left={`${markerPosition * timelineWidth - box.left}px`}
                                                style:width={`${span}px`}></span>
                                        {:else if marker.event.type === 'click'}
                                            <span class="event-glyph" aria-hidden="true"></span>
                                        {/if}
                                        {#if !invalid && (isRetime(marker.event) || (span === 0 && marker.event.type !== 'click'))}
                                            <span class="marker-icon"><EventIcon type={appearance} size={isRetime(marker.event) ? 16 : 22} /></span>
                                        {/if}
                                        {#if invalid}<span class="voice-alert" aria-hidden="true">!</span>{/if}
                                        {#if !(picked && selectedIds.size > 1) && (hasSourceRange(marker.event) || (isFreeze(marker.event) && clock.picture))}
                                            {#if hasSourceRange(marker.event)}
                                                <span class="duration-handle" data-edge="start" aria-hidden="true" title={text.resizeStart}></span>
                                            {/if}
                                            <span class="duration-handle" data-edge="end" aria-hidden="true" title={text.resizeEnd}></span>
                                        {/if}
                                    </button>
                                {/each}
                            </div>
                        {/each}
                    </div>
                {/if}
                {#if clock}
                    {#if selectionRectangle}
                        <div class="selection-rectangle" aria-hidden="true"
                            style:left={`${selectionRectangle.left}px`} style:top={`${selectionRectangle.top}px`}
                            style:width={`${selectionRectangle.width}px`} style:height={`${selectionRectangle.height}px`}></div>
                    {/if}
                    {#if snapGuide !== null}
                        <div class="snap-guide" aria-hidden="true" style:left={`${snapGuide / clock.duration * 100}%`}></div>
                    {/if}
                    <div class="second-lines" aria-hidden="true">
                        {#each secondTicks as tick (tick.time)}
                            <span style:left={`${tick.time / clock.duration * 100}%`}></span>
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
    .trim-tool { display: inline-flex; }
    .trim-tool .button:disabled { pointer-events: none; }
    .zoom .mode { padding-inline: 5px; }
    .zoom .mode[aria-pressed='true'] { color: var(--accent-text); border-color: var(--accent-text); background: var(--selection); }
    .tool-divider { height: 23px; margin-inline: 3px; border-inline-start: 1px solid var(--border-strong); }
    .timeline {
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
    .track-labels, .timeline-content { display: grid; grid-template-rows: var(--recording-height) auto; gap: var(--row-gap); min-width: 0; }
    .track-group-labels, .track-groups { display: grid; grid-auto-rows: max-content; gap: 4px; }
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
    .has-clip { position: relative; overflow: hidden; border-color: var(--accent-text); background-color: var(--selection); }
    .retime-region {
        position: absolute; z-index: 1; inset-block: 0; min-width: 1px; overflow: hidden;
        display: grid; place-items: center; color: var(--event-color); pointer-events: none;
        border-inline: 1px solid color-mix(in srgb, currentColor 82%, transparent);
        background: color-mix(in srgb, currentColor 23%, transparent);
    }
    .retime-region[data-type='slowdown'] {
        border: 0;
        border-radius: 4px;
        box-shadow: inset 0 0 0 2px color-mix(in srgb, currentColor 82%, transparent);
    }
    .retime-region span {
        display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 28px; height: 28px;
        width: max-content; visibility: hidden;
        box-sizing: border-box; padding-inline: 3px; border-radius: 14px; font-size: 11px; font-weight: 600;
        background: var(--surface); border: 1px solid currentColor;
    }
    .retime-region span:global([data-fits]) { visibility: visible; }
    .marker-track { display: block; position: relative; overflow: hidden; }
    .event-marker {
        position: absolute;
        display: grid;
        place-items: center;
        height: calc(var(--event-height) - 4px);
        padding: 0;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--event-color, var(--accent-text));
        cursor: var(--scrub-cursor);
        touch-action: none;
    }
    .event-marker:hover, .event-marker:focus-visible { background: var(--selection); }
    .event-marker.compact-start { border-start-start-radius: 0; border-end-start-radius: 0; }
    .event-marker.compact-end { border-start-end-radius: 0; border-end-end-radius: 0; }
    .event-marker.chosen, .event-marker.invalid { box-shadow: inset 0 0 0 1px currentColor; }
    .event-marker.chosen { background: var(--selection); z-index: 1; }
    .event-marker.invalid { color: var(--error-text); }
    .voice-alert { position: absolute; inset: 0; margin: auto; z-index: 1; display: grid; place-items: center;
        width: 16px; height: 16px; border-radius: 50%; background: var(--error-text); color: var(--surface);
        font-size: 12px; font-weight: 750; line-height: 1; pointer-events: none; }
    .event-marker .event-glyph { width: 20px; height: 20px; }
    .track[data-track='retimes'] .event-marker { overflow: hidden; }
    .track[data-track='retimes'] .marker-icon { z-index: 1; background: var(--surface); border-radius: 4px; padding: 1px; }
    .track[data-track='retimes'] .duration-handle { z-index: 2; }
    .marker-icon { display: grid; place-items: center; pointer-events: none; }
    .interval-line {
        position: absolute;
        top: 50%;
        height: 4px;
        border-radius: 2px;
        background: currentColor;
        transform: translateY(-50%);
        pointer-events: none;
    }
    .interval-line::before, .interval-line::after {
        position: absolute;
        top: 50%;
        width: 4px;
        height: 20px;
        border-radius: 2px;
        background: currentColor;
        content: '';
    }
    .interval-line::before { left: 0; transform: translate(-50%, -50%); }
    .interval-line::after { right: 0; transform: translate(50%, -50%); }
    .interval-line.clippedStart { border-start-start-radius: 0; border-end-start-radius: 0; }
    .interval-line.clippedEnd { border-start-end-radius: 0; border-end-end-radius: 0; }
    .interval-line.clippedStart::before, .interval-line.clippedEnd::after { display: none; }
    .duration-handle {
        position: absolute;
        inset-block: 0;
        width: min(18px, 40%);
        cursor: var(--scrub-cursor);
    }
    .duration-handle[data-edge='start'] { left: 0; }
    .duration-handle[data-edge='end'] { right: 0; }
    .event-marker:focus-visible { outline: none; }
    .playhead { position: absolute; inset-block: 0; width: 2px; z-index: 3; translate: -50%; background: var(--accent-text); pointer-events: none; }
    @media (max-height: 520px) {
        .zoom .button { min-height: 23px; }
        .timeline { --ruler-height: 23px; --row-gap: 3px; }
    }
</style>
