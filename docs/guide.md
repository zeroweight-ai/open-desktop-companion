# ZeroWeight Desktop

Local developer preview for macOS arm64. The shared Windows x64 target still needs a Windows build and device tests. The packaged app includes both test models and the Hermes Agent runtime. Keep this preview local pending model redistribution clearance and signing.

## Run the companion

Open `release/ZeroWeight-darwin-arm64/ZeroWeight.app`. For development, use `npm start`. No account or system Python is needed in the packaged app.

1. The app starts in **Full window**, filling the desktop work area. Use the layout menu at the top to switch to **Small chat**, **Input only** below the avatar, or **Hide chat**. Click the avatar or press Cmd/Ctrl + Shift + Space to reopen chat. Drag to move. The star tray menu or right-click opens settings, shows or hides the companion, or quits.
2. Send a first message to open Settings with your draft, or use the gear. Under LLM, select OpenAI and either authorize an eligible ChatGPT plan in your browser or enter an API key. OpenRouter also accepts browser authorization or a key. Save & send submits a pending message once. Cancel preserves the draft. Shift + Enter adds a line. Stop cancels the current stream. Retry uses the last question. Switching to Mizune opens her own history.
3. For an English voice demo, add Deepgram and Gemini keys. The default speech provider is Gemini 3.8 Flash TTS with the Kore voice. Saved API keys appear as a fixed row of dots. Switch to Talk to hide the text input. Hold the microphone icon to talk and release to send, or click the waveform for hands-free. Use headphones for the first duplex trial. With TTS connected, a visible avatar speaks replies to both typed and spoken messages. Hide avatar stops playback and keeps chat open for silent replies. Show avatar restores speech on subsequent turns. Read aloud and the voice test are explicit playback requests and work even while hidden.

   In **Talk → Hands-free**, choose **Hide chat** to leave just the avatar. This stops the camera. Click the avatar to return or right-click it and choose **End hands-free** to stop. Closing the chat window with its system close button ends the session.

   The hands-free microphone beside the avatar turns green when connected, amber when listening locally, and blue while connecting or reconnecting. Blue pulses unless reduced motion is enabled. The tray tooltip also reports the current state.

   After 30 seconds without detected speech, **Listening locally** means the ASR connection is closed. The microphone stays on. Local voice detection reconnects on speech, sending up to 300 ms of buffered audio followed by audio collected during connection setup. Mute or end the session to stop capture and discard the buffer.

   In Settings → TTS, choose the provider and voice, then click **Test connection & play sample**. It uses the current fields, including unsaved changes, and sends a short sample phrase to that provider. Normal synthesis charges may apply. The test uses neither microphone nor chat model. Save settings to keep your selection.
4. While drafting a message, switch back to Text. Confirm that speech stops and any interim transcript appears separately. Mute closes the microphone. Stop also cancels playback and inference.
5. Camera → Look once attaches a fresh photo to the next submission. While chatting leaves local preview active. Select Attach next for each visual question. Stop camera clears the preview. A retry needs a new attachment. No screen capture.
6. Test private mode and delete history in Settings. Quit via the tray. Reopen and verify no microphone or camera starts.

## Replies, reactions and timing

A reply can arrive as several chat bubbles. Retry repeats the original question and replaces the whole turn. Read aloud replays one bubble. When Hermes starts using tools or delegates work, the companion announces it in English. Repeated calls are grouped. With Hermes enabled, Talk acknowledges common English clock and web search requests immediately on transcript commit. Other Talk requests get a brief notice if no reply or tool event has arrived after 900 ms. TTS startup depends on the provider. Longer waits trigger updates after 10–15 seconds and every 30 seconds thereafter until the answer starts or you cancel. Notifications omit arguments and results and stay out of the model’s conversation history. Spoken notices and individual message segments can incur additional speech charges.

Talk sends the raw transcript immediately. Its system prompt asks the model to interpret sound-alike words in context and clarify important ambiguities. After the first tool event or reply text, a separate editing request sends the transcript and up to 600 characters each from the previous two messages to the selected chat provider. This can incur an extra model charge. The editor receives no image or tools. Accepted corrections update the displayed question and future conversation history only. If editing fails, times out or a new turn starts first, the original wording stays in place.

In **Settings → General**, choose **Off**, **Subtle**, **Natural** (default), or **Expressive** for expressions and gestures. The chat model can attach a cue such as `[curious:tilt]` to a new message. The app removes recognized cues from speech and chat, and plays each gesture as its message starts. The speech motion model still drives lip sync, blinks and head motion.

**Quick vocal acknowledgment in Talk** is on by default with a visible avatar and configured speech output. A local synthesized “mm-hm” can start around 480 ms after the last detected voice frame, including during push-to-talk finalization or a likely hands-free endpoint. It can sound different from the selected voice. Resuming speech cancels a pending cue. The agent waits for committed input.

The 800 ms target depends on endpoint detection, providers and audio hardware. The Electron smoke test checks a simulated endpoint using a muted Web Audio analyser. For real Talk sessions, the panel’s Performance API records the latest `voice-end-to-acknowledgment`, `voice-end-to-progress` and `voice-end-to-playback` measures separately. Use the playback measure for the first model reply. It estimates output timing from local voice detection and the audio clock, excluding acoustic device calibration.

## Hermes Agent

**Settings → General → Hermes Agent** starts on for existing and new profiles. Text and Talk can use Hermes tools, including terminal commands, file edits and delegation. The chat header shows the current tool. Hermes can pause for a question or request one-time approval for a sensitive command. Ordinary operations can run without prompting, including during hands-free chat. Stop cancels the current turn. Previously completed actions remain in effect.

The agent starts in the Hermes/workspace directory inside ZeroWeight's user data. This is a working directory, not a sandbox. Tools have the app’s OS permissions. The selected chat credential and attached image go to the local Python agent. Tool results may be sent to the model. Integrations that require extra software, accounts or keys need separate setup. The desktop app runs interactive tasks and does not start a standalone gateway or cron service.

Turn the switch off and save for tool-free chat. Private sessions use a temporary Hermes profile per turn and skip memory and background review. Actions outside that profile, such as editing a document or using a service, can persist. Clearing chat history leaves the agent workspace and memory intact.

## Data, credentials and costs

The selected LLM provider receives up to 40 recent committed messages, a persona and explicitly attached images. The selected ASR service receives audio while connected, including the short lead-in on wake. The selected TTS service receives cleaned reply text. Any request, even one canceled in progress, can incur costs. Data already sent cannot be recalled. Provider retention and pricing apply. Private mode only changes local history persistence. There is no automatic provider switching or speculative network traffic.

The app stores settings, positions and per-character conversations as plaintext in Electron userData/companion.json. Keys use the system credential store under ZeroWeight Desktop. Manage all six providers in Settings → API Keys or edit a key in any feature tab. Each provider shares one key across features, including edits made before saving. Clear the dots and save to delete that key for every feature. Cancel discards edits. The LLM, TTS and ASR tabs select providers and methods independently. General controls the character and privacy settings.

[ChatGPT plan sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) uses a local public client, PKCE, a short-lived loopback callback, verified identity and explicit plan permission. Select a model from the returned catalog. [OpenRouter authorization](https://openrouter.ai/docs/guides/overview/auth/oauth) grants a user-controlled API key billed against account credits. Browser credentials are encrypted by Electron safeStorage in connections.bin under userData. Disconnect clears the local credential and requests revocation for ChatGPT. Revoke OpenRouter grants in the provider dashboard as well. Browser authorization and Disconnect take effect immediately. Save settings applies key changes and provider choices. Manual keys are checked on use.

The direct speech integrations use API keys. OpenRouter is a separate browser-authorized option for either speech tab. The provider may forward content to the chosen model vendor. [Transcription](https://openrouter.ai/blog/tutorials/transcription-on-openrouter/) accepts a complete recording on release, up to 60 seconds, with no hands-free support. [Speech](https://openrouter.ai/blog/tutorials/text-to-speech/) uses Voxtral Mini and decodes MP3 progressively once each speech segment is sent. These account credits are separate from a ChatGPT subscription. Hermes can maintain its own memory and logs in the app profile. Conversation history is unencrypted, so use a private session for sensitive work. Remove keys and history before uninstalling if desired. Remove the app bundle or Windows unpacked folder after quitting. User data remains separate from the application files.

Example non-secret configuration, entered through Settings

```json
{
  "character": "yumi",
  "llm": "OpenAI",
  "methods": {"llm":"key","tts":"key","asr":"key"},
  "asr": "Deepgram",
  "tts": "Gemini",
  "voices": { "Gemini": "Kore" },
  "patient": false,
  "hermes": true,
  "incognito": false
}
```

## Build and verify

For standalone tests, follow the [quick start](../README.md#start-contributing). Full builds require separately obtained inputs. Setup does not download them. To override the default locations, export the following variables in your shell before building.

| Variable | Required directory contents |
| --- | --- |
| `ZW_ENGINE_DIR` | VTubify engine with installed workspace dependencies, license and notices |
| `ZW_MODELS_DIR` | Yumi and Mizune files named `yumi.oac`, `mizune.oac` and matching `*.cover.webp` |
| `ZW_ANIMATION_DIR` | Animation project with `motion/`, `render/`, `checkpoints/motion_generator/` and integration fixture `assets/audio/tts2.wav` |

Use Node 22.12 or newer, npm, Git and uv on the target architecture. Keep the sibling VTubify checkout with its engine workspace dependencies installed and both platform models available. Keep `../Marketing/Youtube/VTubify/tools/vtube_animation` available at build time with its checkpoints, motion Python files, renderer TypeScript and test audio. The first developer setup downloads build inputs including the CPU dependencies pinned in `workers/motion-requirements.txt`. No first-chat installer runs.

```sh
npm ci
npm run setup
npm test
npm run test:integration
npm run replay
npm run smoke
npm start
npm run package
```

Setup fetches pinned Hermes sources and CPython. The ordinary build uses the local inputs. The packaging step may download Electron. Set ELECTRON_ZIP_DIR to the directory containing the matching official runtime archive to package offline. Build on each native OS in a separate workspace. Packaging replaces the generated output for that target.

- macOS arm64 produces `release/ZeroWeight-darwin-arm64/ZeroWeight.app`. For an isolated offline check run `release/ZeroWeight-darwin-arm64/ZeroWeight.app/Contents/MacOS/ZeroWeight --smoke`. Sign nested Python libraries, native modules and Electron helpers before the outer bundle with hardened runtime and appropriate camera and audio entitlements. Notarize and staple before distribution.
- Windows x64 should produce `release/ZeroWeight-win32-x64/ZeroWeight.exe`. Run with `--smoke` on the target machine. Check native keyring loading, bundled Python paths, GPU acceleration, transparent mouse forwarding and media privacy settings before creating and signing an installer. No signed installer has been produced.
- Smoke creates an isolated temporary profile. It uses the actual renderer, packaged Python transport and simulated model deltas. It makes no paid calls. Development smoke also saves two local UI screenshots in .build.
- Optional paid transport checks use only the selected provider. Set ZW_TEST_KEY privately in the test environment and ZW_TEST_VOICE for Cartesia or ElevenLabs output. Run `node scripts/live.mjs Deepgram mic --allow-billing` or `node scripts/live.mjs Cartesia out --allow-billing`. The input check sends silence and verifies the socket stays open briefly. The output check requests a fixed sentence and counts PCM without playback. These do not establish recognition accuracy or conversational latency.

## Architecture and boundaries

The sibling engine at 1186a4d36041ad289bcd267662ef02f46d0976c6 supplies TypeScript source, not a native Rust ABI. The engine uses WebGL2, so Electron 45.7.0 hosts the existing renderer and Web Audio with isolated sandboxed windows. A temporary listener on 127.0.0.1 receives browser authorization callbacks only. The single chat panel coordinates turns. The main process owns windows, OS credentials, persistence and sockets. The host only accepts provider choices from a fixed list. The preload exposes scoped event, update and request channels. The renderer has no direct shell access.

- `scripts/build.mjs` loads the engine packages from ../Vtubify/engine/node_modules and copies yumi.oac and mizune.oac from ../Vtubify/Frontend/platform/public/models. `ui/avatar.js` calls readOac, new Avatar, new AvatarView with null background, whenReady, setParameter, update and render. The runtime clamps known parameters. HeadRoll, HeadPitch, GazeY, MouthForm and MouthOpen are driven alongside engine behaviors. WebGL framebuffer alpha drives native ignore-mouse toggling. Hidden windows skip drawing. The overlay is separate from the focusable chat panel.
- `hermes_worker.py` hosts [Hermes AIAgent](https://github.com/NousResearch/hermes-agent/tree/7927b03e7f8790966cdc82a7cc921fbb63342622) with the core dependencies from its lockfile. `hermes.cjs` sends the current turn over private pipes, handles response streaming and relays approval and clarification prompts. Turns are capped at 60 iterations and 15 minutes. With Hermes Agent disabled, `worker.py` builds stateless requests in a restricted process and Electron streams provider SSE directly.
- `ui/core.mjs` and `ui/panel.mjs` own commits, retries, mode changes and revocation. Generation and sequence checks isolate late deltas. `ui/audio.mjs` owns per-stream IDs, input revisions, response ducking and the playback clock. `ui/mic.js` emits 10 ms mono PCM frames with sample counters. The panel normally batches 80 ms for ASR. The host queues up to 160 packets during the 12-second connection deadline. Output uses a 50 ms scheduling lead, bounded queued sources and smoothed analyser energy. Timing events drive captions when available. Hands-free uses Chromium echo control plus local WebRTC AEC3, noise suppression and VAD in a 48 kHz AudioWorklet. The avatar’s post-gain signal supplies the render reference. A waveform correlation check suppresses strong delayed matches before streaming. Real device delay and Bluetooth behavior remain unverified.
- `speech.cjs` handles provider-specific WebSocket messages. `scripts/trial.mjs` is replay-only and excluded from packaging. The production coordinator uses committed inference. Speculative transcripts cannot trigger tools.

## Speech playback

The main process writes incoming synthesized audio to a temporary file under the app’s temporary-speech directory. It removes the directory entry immediately where supported, then releases the file when playback ends, stops, fails or is replaced. The renderer keeps up to two seconds of audio scheduled. Each completed audio block makes room for more, including when the chat is hidden. This also applies to previews and private sessions. Microphone input is separate from this queue.

## Speech-driven avatar motion

Show the avatar and open Settings → TTS. Wait for **ONNX ready on CPU**, then select **Test connection & play sample** to see the selected voice animate the character. This test uses your TTS provider and can incur charges. Normal replies and Read aloud use the same animation path.

The build copies VTuberAI’s distilled audio encoder, motion generator, style presets and streaming runtime from the VTubify video project. It bundles that project’s `render/retarget.ts` and blendshape helpers. The app needs no access to the source checkout at runtime. Verify model and dependency redistribution rights before release.

- `motion_worker.py` runs in the bundled Python runtime, separate from Hermes. It uses the neutral talking preset, two intra-op threads and one inter-op thread per sequential ONNX session. Both sessions must report only CPUExecutionProvider. ONNX telemetry is disabled. WebGL2 still draws the avatar.
- `ui/motion.mjs` sends short windows of scheduled speech samples through private IPC. The worker resamples to 16 kHz and returns 25 fps frames with 52 blendshapes, quaternion and translation. No microphone, camera, provider credentials or transcript enter this worker. Audio and generated frames stay in memory.
- `motion.cjs` maps finalized and provisional frames into OAC parameters with a rolling three-second history. Frames follow the output clock and scheduled buffer boundaries. Early previews cover model lookahead. If frames are unavailable, the existing level-driven mouth animation continues without waiting for inference.
- `ui/avatar.js` blends the generated pose into the idle rig. Model-driven blinks and head tracking replace automatic blinks and idle sway during speech. Engine breathing, gestures and physics continue. Stop, Hide and a new reply discard previous animation. The optional offline video lip override and scripted emotion timeline are not used.

## Provider matrix

The direct speech rows target English and the providers' default public endpoints. No regional residency is asserted. Input is mono signed PCM16 at 16 kHz and output is mono PCM16 at 24 kHz. The wire contracts have fake-transport tests only. Live model availability, entitlement, regional limits and cross-provider combinations need verification.

| Service | Wire contract and implemented behavior | Remaining checks |
| --- | --- | --- |
| OpenAI | GPT-4.1 mini via API key or authorized ChatGPT catalog model via Responses, text and optional JPEG | Live text and visual response, quota and latency |
| OpenRouter | Account or API key, GPT-4.1 mini, Whisper 1, Voxtral Mini | Live billing, availability and voice format |
| [Deepgram Flux](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot) | v2 listen, flux-general-en, start, update, eager end, resume, end | Release sends silence for endpoint evidence. Test early and late finals |
| [ElevenLabs Scribe](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/client-side-streaming) | v1 scribe_v2_realtime, manual hold and hands-free VAD, partial and committed segments | Live commit boundaries and overlapping revisions |
| [Gemini Developer](https://aistudio.google.com/docs/live-api/live-transcribe) | v1beta gemini-transcribe-live-1, interim and final replacement, audioStreamEnd | Live final grouping and supported accounts. No Vertex auth |
| [Gemini 3.8 Flash TTS](https://ai.google.dev/gemini-api/docs/speech-generation) | Streaming Interactions API, 24 kHz mono PCM, one request per text segment | Live audio and latency |
| [Cartesia](https://docs.cartesia.ai/api-reference/tts/websocket) | Sonic 3, 2026-08-14, contexts, continuation, word timestamps and cancel | Voice access and timing continuity |
| [ElevenLabs speech](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-multi-stream-input) | v1 multi-stream-input, eleven_flash_v2_5, flush, close and character alignment | Voice support and relative timestamps |
| [Deepgram Aura](https://developers.deepgram.com/docs/tts-ws-flush) | v1 aura-2-thalia-en, Speak, Clear and Flush capped at 20 per minute | No word timestamps. Verify quotas and playback |

See [verification and release gaps](VERIFICATION.md) for actual measurements and scope.
