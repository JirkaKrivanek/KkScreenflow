# Kk Screenflow

> This project was created through vibe coding.

## Key features

Kk Screenflow helps you create multilingual video tutorials from screen recordings:

1. Write your voiceover in your primary language. Use AI to proofread it and translate it into any additional languages you need.
2. Generate spoken voiceover audio files with AI voice models.
3. Create one or more timelines directly in DaVinci Resolve with a single click.

## Workflow

1. Record an application or window, then import the recordings into the Media Pool in DaVinci Resolve.
2. Open Kk Screenflow and create a project, preferably by cloning a prepared template to keep a consistent style.
3. Edit the recording in Kk Screenflow. This editing workflow can be much more efficient than cutting directly in DaVinci Resolve.
4. Add voiceovers in your primary language, have their scripts proofread and translated, then generate audio files for the languages you choose.
5. Create one or more timelines in DaVinci Resolve with a single click, then continue working with them in Resolve as usual.

Kk Screenflow is a **DaVinci Resolve Studio** plugin for turning screen recordings into video tutorials. Arrange clips, time click highlights, zooms, and voiceovers, then build editable Resolve timelines in multiple languages from the same sequence.

**Version 0.57.1** · [Download as ZIP](https://github.com/JirkaKrivanek/KkScreenflow/archive/refs/heads/main.zip) · [Detailed specification (Czech)](specification.md)

In **Translations and voiceovers**, place the cursor in the original script and open **Voice instructions** below it to add ElevenLabs delivery cues. Check several options to combine them in one block, such as `[deep voice, pause]`. Place the cursor inside an existing block to edit it. The menu keeps custom wording and normalizes spacing in the edited block. Proofreading and translation keep bracketed text exactly as written.

To use Higgsfield voices such as Arthur, open **Settings → AI providers → Connect Higgsfield** and finish signing in in your browser. Select **Higgsfield · Eleven v4** in the usual voice picker. Browsing voices and playing existing catalog samples use no Higgsfield credits. Generating a voiceover uses credits from your plan. Preview errors identify the voice and include technical details when available. Inline audio tags apply to narration. The public [OAuth client document](https://jirkakrivanek.github.io/KkScreenflow/oauth/higgsfield-client.json) identifies the plugin and lists its local callback address. It contains no account credentials.

To remove part of a recording, place the playhead at the first unwanted frame, add a **Speed Change**, and choose **Cut** in the inspector. Set the source range duration there or drag either edge of the selected Cut on the recording track. Drag its body to move it. A yellow scissors diamond marks the splice. Selecting it expands the removed range so you can scrub its original frames. Playback and every Resolve output skip the removed picture and original audio without a gap. Cuts can touch and can reach either end of the recording. Keep at least one source frame.

New events and markers start on retained frames. A Cut moves starts it covers to the nearest available retained frame, preferring the earlier frame when distances match. A zoom or voiceover can continue across a splice at its original duration. A speed change still applies to retained frames in its range. A Cut and the moves it causes share one Undo step. Shortening or deleting the Cut leaves those moves in place. The source recording stays intact.

For variable-frame-rate recordings, exports use source video timestamps when available. Click highlights are rendered at the source resolution before zooming. Rebuild any existing timelines to apply these fixes.

Generated Fusion backgrounds for click highlights, device frames, and output sizing use 32-bit floating-point precision to preserve gradients in SDR and HDR screen recordings. Rebuild timelines created with earlier versions, then render the new timelines from Resolve.

Routine successful operations complete without a notification. Notifications primarily report errors and important warnings, including incomplete results. An interrupted voiceover generation reports how many recordings were saved, and a scene scan reports when no new transitions were found.

## Installation

1. Extract the ZIP and open the [`src/`](src/) folder. It contains the ready-to-use plugin, which runs in the Electron runtime included with DaVinci Resolve Studio.
2. Create the destination folder for your operating system and copy the **contents** of `src/` into it. Place `manifest.xml` directly inside `com.kkscreenflow.resolve`.
3. Launch DaVinci Resolve Studio. If it was running during installation, restart it. Open the plugin from **Workspace → Workflow Integrations → Kk Screenflow**.

| Operating system | Destination folder |
| --- | --- |
| macOS | `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.kkscreenflow.resolve` |
| Windows | `%PROGRAMDATA%\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.kkscreenflow.resolve` |

Media Pool access requires `WorkflowIntegration.node`. The plugin looks for it next to `main.js` and in `Developer/Workflow Integrations/Examples/SamplePlugin/` within the Resolve Studio installation. Use the module that matches your Resolve version and system architecture.

## Simulated cursor

In the project inspector, open **Interactions** and enable **Simulate cursor**. Choose a translucent gray **Circle** (default), an **Arrow**, or a medium-gray **Rounded arrow** at 75% opacity. The project saves the shape, visibility interval (1, 2, 5 or 10 seconds, or 10 minutes for near-continuous display), and **Cursor movement delay** (0–5 seconds). Simulation is off by default. The visibility interval defaults to 2 seconds and the movement delay defaults to 1 second, including in older projects. Select 0 seconds to remove both waits around movement.

Build a new Resolve timeline to see the cursor in Fusion. It appears at the first click, even if there is only one, and glides to each following click on time. The cursor moves in recording coordinates, so it pans and scales with the picture throughout animated zooms.

On newly built timelines, Fusion outlines all three cursor shapes and all five click styles. A dark stroke sits over each click highlight, including both edges of a ring. Soft Edge feathers the fill and softens the stroke in proportion to its thickness so it stays visible on bright footage. The click opacity setting applies to the whole effect. Rebuild a timeline to update existing effects.

Between two clicks, let N be the visibility interval and M the movement delay. When the gap on the Resolve timeline is at least 2 × N + 3 + 2 × M seconds, the cursor waits at the first click for N seconds, fades out over 0.5 seconds, stays hidden there for at least 2 seconds, and fades back in over 0.5 seconds at the same spot. It then waits M seconds, eases to the next click over N seconds, and waits there for the final M seconds before the click. In shorter gaps, the cursor stays visible and starts moving immediately. It reaches the target M seconds before the next click and waits there. For example, with clicks five seconds apart and a one-second delay, the cursor moves for four seconds and rests for one. If time is tight, Screenflow shortens the wait to leave at least a quarter second for motion, or half the gap for clicks less than half a second apart (rounded up to a whole frame).

**Hide cursor between clicks** is enabled by default, including in older projects. Turn it off to keep the cursor visible throughout the gap with the same motion and waits. The cursor appears at the first click. After the last click, it stays in place for N seconds and fades out if the recording lasts long enough.

Click highlights remain independent. When several clicks land on one output frame, the last one sets the cursor position. Rebuild existing timelines to apply the new motion to their Fusion compositions.

### Hide individual click highlights

Select a click and open its **Click** tab. **Show click** defaults to **Yes** for both new and existing clicks. Choose **No** to hide just that click’s animation in the effects preview and on newly built timelines. Its marker stays editable. With cursor simulation enabled, the cursor still reaches the point at the specified time and uses it for visibility timing, even if every highlight is hidden. For example, hide B and C in a sequence A → B → C → D to guide the cursor through all four points while showing only A and D. With simulation off, hidden clicks produce no visual effect.

## Click styles

In the project inspector, open **Interactions** and set **Default click style**. Existing and new projects start with **6 · Expand** until a default is saved. Choose from **1 · Pulse**, **2 · Thick ring**, **3 · Spark**, **5 · Burst**, and **6 · Expand**.

The same tab sets **Size** (10–200%, default 100%), **Color** (silver, `#C0C0C0`), **Opacity** (0–100%, default 80%), and **Soft Edge** (0–0.2, default 0.01). Soft Edge feathers the Fusion mask contours. The double-check button clears individual overrides in one undoable edit so all clicks on the source timeline follow the project settings.

Select a single, double, or long click and open its **Click effect** tab to set individual overrides. Any setting without an override follows the project. **Use project settings** clears the selected click's overrides. The editor preview shows the chosen appearance. When you build a timeline, Resolve generates editable Fusion nodes with the opacity applied to the entire effect.

## Create your first tutorial

1. Open a project in Resolve and add your screen recording to the **Media Pool**.
2. In Kk Screenflow, choose **New project**, select a parent folder, and enter a name. Open **Clip → Add clip** to select a recording from the Media Pool.
3. Find the frame you want in the preview and add an event. Use events to highlight clicks, zoom into the frame, change playback speed, freeze the image, or add voiceovers.
4. For multilingual narration, set the project languages and voices. Open **Translations and voiceovers** to proofread scripts, translate them, and generate recordings. Missing or outdated recordings add a red exclamation mark to the button and a centered exclamation mark to each affected voiceover on the timeline. The dialog highlights affected voiceovers and languages in red and shows what each language needs. Use **Translate N changed** to translate only missing or outdated texts across the project languages; its arrow menu offers **Translate all** to translate every nonempty original again. The count updates as you edit and save texts. After editing a script, you can regenerate just the recordings that changed. If timeline creation warns that recordings would be skipped, open **Translations and voiceovers** directly from the warning to review the first affected voiceover.
5. Choose **Create timeline**. You can create one timeline per language, a shared video timeline with separate language tracks, or a main video timeline with separate audio timelines. The progress dialog shows the current phase and, for batches, the name and position of the timeline being built. You can continue editing the result in Resolve.

Open **Clip** to see the clips in playback order. Add clips from the current Resolve Media Pool, drag their names to reorder them, or use the up and down buttons. You can add the same Media Pool clip more than once. Each instance has its own events and markers. Every addition, reorder, and removal is one Undo step.

An event belongs to the clip where it starts. Drag its start across a clip boundary to move it to the other clip. If you reorder a clip, its events and markers move with it. If you remove a clip, its events and markers are removed with it. Undo restores the clip and its events in one step. The original media stays in the Media Pool.

Click animations and voiceovers can continue into the following clips. Zoom transitions, speed changes, freeze frames, and cuts belong within a single clip. When a voiceover in any project language extends beyond the last clip, the timeline flags that voiceover and **Create timeline** is disabled until you resolve the overrun. Projects saved with one recording open with that recording as their first clip.

A new **Zoom** lasts one second by default. At 100%, it starts at the playhead and zooms to 200%. If the image is already enlarged, the new zoom returns it to 100% and ends at the playhead. The new zoom-out is selected and the playhead stays in place. The add button is disabled during an existing zoom transition. When the preferred position is too close to a neighboring zoom or the end of the available range, the editor shifts the new zoom within the same gap. If the entire gap is shorter than one second, the zoom fills the gap. Zooms can touch exactly and can be dragged past each other where there is room.

Add a **Speed change** event and choose **Speed change** or **Freeze** at the top of its inspector. Set the source range and playback speed for **Speed change**, or the output hold duration for **Freeze**. The event remembers both modes' settings when you switch. Both modes share the **Speed change** track and keep their own colors and icons. Retiming events can touch exactly and can be dragged past each other when there is room on the other side. The editor keeps their ranges from overlapping. If switching modes would overlap a neighbor or exceed the visible clip range, the current mode stays selected.

Playback speed ranges from 1 to 1600%. New speed changes start at 100%, which keeps playback at its original speed. A two-second source range takes four seconds at 50%, two at 100%, and one at 200%. The shortest output span is one frame. Speed changes and freeze frames appear as colored blocks along the bottom of the recording track. The speed percentage appears when it fits at the current zoom level. Click a block to select it or drag its body to move it. Drag either edge of a speed block to trim it. A freeze frame has a right handle for adjusting its duration. While you trim a speed change or freeze, the timeline grows or shrinks at a constant number of pixels per second. Hold the handle near the right edge to scroll past the original end. Press Escape to cancel the trim and restore the previous view. Starting positions for clicks, zooms, markers, and voiceovers follow the new timing. Fusion zoom and click keyframes account for the clip’s playback speed so they appear at the planned time. Rebuild previously generated timelines to apply the timing correction. Voiceover recordings keep their original playback speed. If Resolve refuses to freeze a clip at its final position, Screenflow applies the freeze in empty timeline space and moves it into position before continuing the build. Markers that land on the same Resolve frame share a timeline marker with their notes combined.

Existing freezes and speed changes are converted when the project opens. Undo and redo are preserved for straightforward conversions. If the old project or its history contains a combination that cannot be replayed under the new overlap rules, the affected version starts with empty undo and redo history. A legacy freeze inside a speed change splits the speed change at that frame so playback still holds and resumes at the saved speed.

Deselect the current event to open the project inspector. From left to right its tabs are **Project**, **Voices**, **Interactions**, **Audio**, **Frame**, and **Output**. Set the project name and languages under **Project**. Manage preferred AI voices, voice instructions and the glossary under **Voices**. Set the Resolve output bin under **Output**. Hover over an icon to see its label. Use the Left and Right Arrow keys to switch tabs when an icon has focus. Screenflow remembers the last selected tab across projects and when you reopen the plugin.

Under **Voices**, use **+** to add a voice. The picker remembers the last model you browsed for each project on this computer, independently of the app’s speech settings. **ElevenLabs · Eleven v4** and **Higgsfield · Eleven v4** have separate catalogs. Voices marked **In project** can still be previewed, but cannot be added twice.

Click the star beside a voice to move it to the top and make it the default for new voiceovers. Existing voiceovers keep their assignments. If the default is unavailable, the first available voice is marked as the fallback. Use the double check mark to assign a voice to all existing voiceovers.

Press **R** to select an event at the playhead without moving it. Press again to cycle through overlapping events and wrap back to the first. If no event is there, the selection stays unchanged. Click diamonds stay centered on their exact time, even when the timeline edge clips part of the diamond.

Click an event in the event list or on the timeline to select it and open its inspector while keeping the playhead in place. Tap **E** or click the eye in the inspector to jump to the selected event. For an event with a duration, the playhead jumps to its nearer boundary and then alternates between its start and end. If both boundaries are equally close, it jumps to the start first.

Select a single **Click** or **Zoom** to edit its crosshair anywhere on the timeline. The crosshair and its black outline stay at 65% opacity. While you drag the target, the mouse pointer disappears so you can see the exact position. Moving the playhead keeps the event selected. Playback hides the crosshair until you pause. If the current zoom crops out the target, an arrow at the edge points toward it. Click or drag in the preview to change the selected event’s target, even when viewing another clip.

While you position a **Click** or **Zoom**, a 400% magnifier shows the preview moving under a fixed crosshair. It moves from the upper right to the upper left to stay clear of your target. The enlarged checkerboard marks the area outside the picture. Release the mouse to hide the magnifier and save the position. If the window loses focus or pointer capture during a drag, Screenflow saves the last position shown. The crosshair stays in place while saving, even if you switch events. If saving fails, the editor reports the error and shows the last confirmed coordinates. Adjusting the zoom scale with Ctrl or Shift leaves it hidden.

Drag from an empty area of the timeline tracks, including the recording preview, to draw a selection rectangle. Events enter or leave the selection as the rectangle crosses them. Click empty space to clear the selection, or press **Escape** while drawing to restore the previous selection. To remove the entire selection, press **Delete** or **Backspace**, or click the trash button in the inspector. Undo restores the whole group in one step.

Drag any selected event to move the group. You can move several zooms together or combine zooms with clicks, voiceovers, speed changes, freezes, and cuts. The move preserves spacing in displayed time to frame precision. On variable-frame-rate recordings, zooms measured in source frames keep their displayed duration to frame precision as well. Every selected event must fit within the visible timeline and clear unselected events on every track. The group can jump an obstacle when all selected events fit at the destination. Undo or redo the entire move in one step.

Dragging an event keeps the playhead at its current timeline position. Hold **E** while dragging to move the playhead with the event at the same time offset from its start. The playhead stops at the first or last available frame if the offset would take it past the timeline. Release **E** during the drag to leave the playhead at its current position.

From top to bottom, the source timeline shows clicks, zooms, the recording, and voiceovers. Zoom and voiceover blocks show a magnifier and microphone respectively. Click markers are diamonds with a pointer icon and stack into additional rows when they are too close together at the current zoom.

Click markers and collapsed Cuts use larger diamonds and icons for visibility. Nearby Cuts stack within the recording track.

Zoom blocks use their exact start and end as snap points. Both edges stay aligned while moving or resizing a zoom around an expanded Cut.

Until a current recording is available, a voiceover starts at its cue and occupies 42 pixels at any zoom level, clipped at the end of the timeline. Both visible edges support snapping to the nearest available frame. Generating audio keeps the start in place and replaces the temporary width with the recorded duration.

A recorded voiceover block starts at its playback cue and ends at the end of the longest current recording among the enabled languages. Snapping uses those boundaries, including when a Cut is expanded. When you snap the start of one recorded voiceover to the end of another, or vice versa, the editor chooses the closest frame that avoids overlap. If the audio ends between frames, a short gap can remain. Preview playback uses the primary language and can end sooner.

Duration events in the same track can share a row whenever their time ranges do not overlap, including when a small gap separates them. Drag an event's start or end handle to trim that event. When two events touch, grab the handle just inside the event you want to trim. The timeline updates the rows after you release the handle.

The editor restores each project’s timeline zoom and scroll position when you reopen it on the same computer. It also restores the playhead for the same source clip.

Press **↑** to move the playhead to the previous timeline point or **↓** to move to the next one. Hold either key to keep moving. Stops include the first and last playable frames, clip joins, markers, clicks, and both ends of timed events across all tracks. An expanded Cut has two stops and a collapsed Cut has one. Points on the same frame count once. Navigation preserves your selection and works with snapping off.

The editor defaults are **Z** for Undo, **Shift+Z** for Redo, and **I**, **O**, and **F** to zoom in, zoom out, and fit the source timeline. **Shift+S** toggles snapping. Hold **S** to temporarily invert snapping while dragging. With snapping enabled, event boundaries and timeline markers can snap to the playhead. The playhead itself still snaps to markers and event boundaries when dragged. Use **⌘+←/→** on macOS or **Ctrl+←/→** on Windows to select the previous or next event of the same type.

Open the **Output** tab to match the source video or choose 480p, 720p, 1080p, or 4K UHD in landscape, portrait, or square. Square output uses the preset's shorter side for both dimensions.

Choose a picture, video, timeline, or compound clip from the Resolve Media Pool as the visual background. It fills the canvas on the first video track, under the recording. Pictures span the output, and moving backgrounds repeat as needed and are trimmed at the end. The recording's audio, voiceovers, and background music use their own audio tracks.

On the same tab, choose optional **Intro** and **Outro** clips from the same Media Pool picker. The intro goes before the recording and the outro goes after it. Each clip has a switch to extend the selected background underneath it. Both switches are off by default. The clips' original audio uses a separate track. Audio-only timelines include that audio and match the video timeline's timing and length. Use the trash segment on the right of a picker button to clear the saved selection.

On the **Frame** tab, enable **Add frame to timeline** to add the optional device bezel. The starting design has a dark bezel, thin silver outer line, rounded corners, and an inner line set to zero width. The outer and inner corner radii are independent, and each line has its own width and color. Their dimensions are percentages of the shorter side of the source recording. Resolve builds the frame and screen mask in Fusion.

On the same tab, **Content size (%)** controls how much space the recording and optional device bezel occupy. At 100% the entire recording fits, centered and touching the edges along one axis. A lower percentage shrinks it around the center. Click highlights stay anchored to the recording, and zooms can take the picture past the output edges.

The frame color dialog offers project colors, preset swatches, all 48 colors from the macOS pencil palette, and RGB sliders with numeric input. Selecting a pencil or swatch applies the color and closes the dialog. For RGB or HEX input, select OK to apply the new value. The project palette shows the current bezel and both line colors, with duplicate values shown once. The dialog keeps a consistent size as you switch tabs and adapts to the plugin window. Kk Screenflow remembers the last color dialog tab across sessions.

Open **Audio** in the project inspector. The **Video audio** and **Background music** panels each have their own normal level and voiceover ducking controls. Video audio starts at 0 dB, and both panels default to −30 dB when ducked. Enable **Duck under voiceovers** in either panel to set that track's ducked level, attack, release, and time offsets. Each generated timeline uses its voiceover recordings to place editable volume keyframes. A shared timeline ducks while any of its languages is speaking. Projects that previously used shared ducking carry over their ducked level and timing to **Video audio** at a normal level of 0 dB.

Choose a song from the Resolve Media Pool in **Audio → Background music**. By default it plays over the main recording. Use **Output** to include the intro or outro independently. Enable **Repeat music to fill** to repeat a short song until it covers that range. At each join the preceding clip fades out for one second and the following clip fades in for one second. The last clip is trimmed as needed and uses **Fade-out when trimmed (s)** at the end. Fades shorten to fit clips that are too short. With repeating off, a short song plays once.

Screenflow creates or reuses a `voiceover` sub-bin inside the configured Resolve output bin, or inside the current Media Pool bin if no output bin is set. The generated timelines reference the WAVs in that sub-bin, including any silence used to match the length of audio-only timelines. Unchanged WAVs already in the sub-bin are reused.

In **Primary video and separate audio timelines** mode, each audio-only timeline keeps Resolve's required video track empty. If a build fails, the notification stays open and shows the error code, the affected output when known, and any technical details returned by Resolve.

When checking which generated WAVs are still in use, Screenflow skips timeline items that Resolve reports have no source media.

Kk Screenflow saves the project in the folder you choose. To reopen it, select the folder containing `project.json`. The source video stays in its original location.

## Optional AI features

Enter your own API key for OpenAI, Google, or ElevenLabs under **Settings → AI providers**. Choose your models and voices under **AI models**. When you use an AI feature, the data needed for that operation is sent to the selected provider. The provider may charge for usage.

Proofreading, translation, and voiceover generation show the operation title, a spinning indicator, and the active AI model. The model line includes the reasoning effort when applicable. Batches also show the current step, for example **Translating text · 1/5**. Voiceover generation can be interrupted from the progress dialog. Voice previews display the active model next to the voice being prepared.

## Development

To build the plugin, install Node.js 20 or later and npm. Run these commands from the repository root.

```sh
npm ci
npm run build
npm test
node skills/publish-resolve-plugin/scripts/publish.cjs --dry-run
```

The [`ui/`](ui/) directory contains the Svelte components and translations. The build writes the generated files to [`src/`](src/). The Electron main process is implemented in [`src/main.js`](src/main.js) and [`src/main/`](src/main/). The last command checks the package and prints its installation path without installing it.

See the [local installation guide (Czech)](specification.md#lokální-nasazení-z-projektu), [tests](tests/), and [bundled dependency licenses](src/THIRD_PARTY_NOTICES.txt) for more details.
