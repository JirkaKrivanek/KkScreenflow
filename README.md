# Kk Screenflow

> This project was created through vibe coding.

## Key features

Kk Screenflow helps you create multilingual video tutorials from a screen recording:

1. Write your voiceover in your primary language. Use AI to proofread it and translate it into any additional languages you need.
2. Generate spoken voiceover audio files with AI voice models.
3. Create one or more timelines directly in DaVinci Resolve with a single click.

## Workflow

1. Record an application or window, then import the screen recording into the Media Pool in DaVinci Resolve.
2. Open Kk Screenflow and create a project, preferably by cloning a prepared template to keep a consistent style.
3. Edit the recording in Kk Screenflow. This editing workflow can be much more efficient than cutting directly in DaVinci Resolve.
4. Add voiceovers in your primary language, have their scripts proofread and translated, then generate audio files for the languages you choose.
5. Create one or more timelines in DaVinci Resolve with a single click, then continue working with them in Resolve as usual.

Kk Screenflow is a **DaVinci Resolve Studio** plugin for turning screen recordings into video tutorials. Use it to time click highlights, zooms, and voiceovers, then build editable Resolve timelines in multiple languages from the same recording.

**Version 0.33.3** · [Download as ZIP](https://github.com/JirkaKrivanek/KkScreenflow/archive/refs/heads/main.zip) · [Detailed specification (Czech)](specification.md)

For variable-frame-rate recordings, exports use source video timestamps when available. Click highlights are rendered at the source resolution before zooming. Rebuild any existing timelines to apply these fixes.

## Installation

1. Extract the ZIP and open the [`src/`](src/) folder. It contains the ready-to-use plugin, which runs in the Electron runtime included with DaVinci Resolve Studio.
2. Create the destination folder for your operating system and copy the **contents** of `src/` into it. Place `manifest.xml` directly inside `com.kkscreenflow.resolve`.
3. Launch DaVinci Resolve Studio. If it was running during installation, restart it. Open the plugin from **Workspace → Workflow Integrations → Kk Screenflow**.

| Operating system | Destination folder |
| --- | --- |
| macOS | `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.kkscreenflow.resolve` |
| Windows | `%PROGRAMDATA%\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.kkscreenflow.resolve` |

Media Pool access requires `WorkflowIntegration.node`. The plugin looks for it next to `main.js` and in `Developer/Workflow Integrations/Examples/SamplePlugin/` within the Resolve Studio installation. Use the module that matches your Resolve version and system architecture.

## Create your first tutorial

1. Open a project in Resolve and add your screen recording to the **Media Pool**.
2. In Kk Screenflow, choose **New project**, select a parent folder, and enter a name. Use **Clip** to select your recording from the Media Pool.
3. Find the frame you want in the preview and add an event. You can highlight a click, zoom into part of the frame, slow down or freeze the footage, or add a voiceover.
4. For multilingual narration, set the project languages and voices. Open **Translations and voiceovers** to proofread scripts, translate them, and generate recordings. After editing a script, you can regenerate just the recordings that changed.
5. Choose **Create timeline**. You can create one timeline per language, a shared video timeline with separate language tracks, or a main video timeline with separate audio timelines. You can continue editing the result in Resolve.

Screenflow creates or reuses a `voiceover` sub-bin inside the configured Resolve output bin, or inside the current Media Pool bin if no output bin is set. The generated timelines reference the WAVs in that sub-bin, including any silence used to match the length of audio-only timelines. Unchanged WAVs already in the sub-bin are reused.

When checking which generated WAVs are still in use, Screenflow skips timeline items that Resolve reports have no source media.

Kk Screenflow saves the project in the folder you choose. To reopen it, select the folder containing `project.json`. The source video stays in its original location.

## Optional AI features

Enter your own API key for OpenAI, Google, or ElevenLabs under **Settings → AI providers**. Choose your models and voices under **AI models**. When you use an AI feature, the data needed for that operation is sent to the selected provider. The provider may charge for usage.

Proofreading and translation show the active model and its reasoning effort. Voice generation shows the model processing the current recording. The completion percentage appears on the left of the progress bar and total elapsed time appears on the right in `MM:SS` format.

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
