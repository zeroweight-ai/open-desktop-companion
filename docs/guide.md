# ZeroWeight Desktop

Local developer preview for macOS arm64. The shared Windows x64 target still needs a Windows build and device tests. The packaged app includes both test models and the Hermes Agent runtime. Keep this preview local pending model redistribution clearance and signing.

## Run the companion

Open `release/ZeroWeight-darwin-arm64/ZeroWeight.app`. For development, use `npm start`. No account or system Python is needed in the packaged app.

1. The desktop app starts with ZeroWeight Mobile’s light palette. Select **Settings → General → Theme** for Dark or System. Closing Settings without saving restores your previous theme. The app starts in **Full window**, filling the desktop work area. Use the layout menu at the top to switch to **Small chat**, **Input only** for a floating message field below the avatar that grows to six lines and then scrolls, or **Hide chat**. Click the avatar or press Cmd/Ctrl + Shift + Space to reopen chat. Drag to move. The star tray menu or right-click opens settings, shows or hides the companion, or quits.
2. Send a first message to open Settings with your draft, or use the gear. Under Chat & vision, select OpenAI and either authorize an eligible ChatGPT plan in your browser or enter an API key. Claude and DeepSeek support separately billed API keys from [Anthropic Console](https://platform.claude.com/) and [DeepSeek Platform](https://platform.deepseek.com/). For a Claude subscription, select **Claude → Subscription → Connect local CLI**. Save & send submits a pending message once. Cancel preserves the draft. Shift + Enter adds a line. Stop cancels the current stream. Retry uses the last question. Choose a built-in or imported character when you select **New chat**. The character stays fixed for the entire chat. **Settings → General → Default character for new chats** applies to new conversations.

   Open **Settings → Characters → New character** and select an `.oac` avatar (up to 100 MB). Check its name, add a system prompt and knowledge notes, then choose a voice or keep the default. Add a provider key under **API keys** to browse voices. Select **Done**, then **Save settings**. Click any character, including Yumi or Mizune, to edit the same fields or replace its avatar. Saved edits apply to future replies in all chats with that character. Imported avatars are copied to the local app profile. The prompt and knowledge are sent to the chat provider with each request.

   Use **New chat** (Cmd/Ctrl + Shift + O) in the sidebar. Search titles and messages, or use the menu beside a chat to rename or delete it. The history button opens the sidebar in smaller windows. Switching chats stops the microphone, camera and current reply. Unsent drafts stay in memory for each chat until you quit. Existing per-character histories become separate chats on first launch.
3. For an English voice demo, add Deepgram and Gemini keys. The default speech provider is Gemini 3.8 Flash TTS with the Kore voice. Saved API keys appear as a fixed row of dots. Switch to Talk to hide the text input. Tap the microphone once for hands-free conversation. Pauses send utterances automatically. Tap again to stop capture and finish your last utterance. Use headphones for the first duplex trial. With TTS connected, a visible avatar speaks replies to both typed and spoken messages. Hide avatar stops playback and keeps chat open for silent replies. Show avatar restores speech on subsequent turns. Read aloud and the voice test are explicit playback requests and work even while hidden.

   In **Talk → Hands-free**, choose **Hide chat** to leave just the avatar. This stops camera and screen sharing. Click the avatar to return or right-click it and choose **End hands-free** to stop. Closing the chat window with its system close button ends the session.

   The dot above the avatar is blue while connecting, orange when connected, gray when listening locally, and red while reconnecting. It disappears when hands-free mode is off. The tray tooltip also reports the current state.

   After 30 seconds without detected speech, **Listening locally** means the ASR connection is closed. The microphone stays on. Local voice detection reconnects on speech, sending up to 300 ms of buffered audio followed by audio collected during connection setup. Switch to Text to stop capture and keep any unsent transcript as a draft.

   In Settings → Voice, select a provider and enter its API key. In **Settings → Characters**, open a character, select its voice provider and click **Choose voice** to search and preview voices. Deepgram offers built-in English voices. With Gemini, Cartesia or ElevenLabs, filter by system or custom voices, or use **Add voice** to enter an ID or clone a voice you have permission to use. Cloning sends recordings to the provider and creates the voice immediately, even if you cancel Settings. Gemini requires a separate consent recording. Provider fees and access limits may apply.

   To test the provider in **Settings → Voice**, click **Test connection & play sample**. It uses the current fields, including unsaved changes, and sends a short sample phrase to that provider. Normal synthesis charges may apply. The test uses neither microphone nor chat model. Save settings to keep your selection.
4. While drafting a message, switch back to Text. Confirm that speech stops and any interim transcript appears separately. The toolbar stop button cancels the reply and playback.
   In Text mode, use the image button or paste images at the cursor. Each attachment adds a numbered tag such as `[Image #1]`. Repeat a tag to refer to the same image. Remove the thumbnail or delete its last tag to detach it. The limit is five images per turn including a shared camera or screen image. JPEG, PNG, WebP and GIF files up to 20 MB each are converted to still JPEGs up to 1568 pixels on the long side. Retry can reuse the latest uploads during the session. Saved chat history retains text, attachment tags and source labels. Camera and screen snapshots are never replayed from history. Hermes and provider logs may retain images.

5. Use the camera icon to choose **Camera** or **Screen or window**. Select **Start sharing**. The app checks typed and spoken requests locally for English and Vietnamese visual cues. It sends a fresh frame only for recognized visual requests or a short follow-up to one. Start a message with `/look` to explicitly include the current view. Choose **Stop sharing** to end the preview. For screen sharing, pick the display or window you want to share. Check the preview before sending. Once a reply arrives, the message label shows whether a camera or screen image was included. The app keeps the last three submitted camera or screen snapshots in memory for two minutes each. Stopping sharing ends capture immediately. A relevant follow-up can still send one buffered image, marked as an earlier view. Use `/recall` for the latest, or `/recall 2` and `/recall 3` for older images. **Forget images** clears the buffer. Starting a new share, switching chats, opening settings, hiding chat, locking or quitting also clears it. After expiry, only the saved description and attachment label remain in chat history. Your selected chat model must support images. Hiding chat or switching to Input only stops sharing.
6. Enable **Private session** in General to use temporary chats. Leaving private mode discards those chats and restores your saved conversations. Quit via the tray. Reopen and verify no microphone or camera starts.

## Replies, reactions and timing

A reply can arrive as several chat bubbles. Retry repeats the original question and replaces the whole turn. Read aloud replays one bubble. After 1.5 seconds without a reply, the app shows a short acknowledgment in Vietnamese or English. If spoken replies are enabled, the character also says it. This can incur speech charges. The acknowledgment stays in the chat as a separate message and is excluded from model context. Expand **Thinking** or **Activity** to see elapsed time, tool steps and their status. Browser step captions are supplied by the agent. Raw tool input and output are excluded from this view.

In regular chats, Hermes opens a visible Chromium window with a separate profile. Follow-up browser requests in the same chat reuse the window. Close it yourself when finished. The default idle timeout is 12 hours since the last browser tool call. Quitting the app or switching to private mode can also close the window. Private chats use temporary browser sessions. If you already have a custom Hermes config, its browser settings take precedence.

Talk sends the raw transcript immediately. Its system prompt asks the model to interpret sound-alike words in context and clarify important ambiguities. After the first tool event or reply text, a separate editing request sends the transcript and up to 600 characters each from the previous two messages to the selected chat provider. This can incur an extra model charge. The editor receives no image or tools. Accepted corrections update the displayed question and future conversation history only. If editing fails, times out or a new turn starts first, the original wording stays in place.

In **Settings → General**, choose **Off**, **Subtle**, **Natural** (default), or **Expressive** for expressions and gestures. The chat model can attach a cue such as `[curious:tilt]` to a new message. The app removes recognized cues from speech and chat, and plays each gesture as its message starts. The speech motion model still drives lip sync, blinks and head motion.

The panel’s Performance API records the latest `voice-end-to-playback` measure. It estimates the time until the first model reply plays from local voice detection and the audio clock, excluding acoustic device calibration.

## Hermes Agent

**Settings → General → Hermes Agent** starts on for existing and new profiles. Text and Talk can use Hermes tools, including terminal commands, file edits and delegation. The chat header shows the current tool. Hermes can pause for a question or request one-time approval for a sensitive command. Ordinary operations can run without prompting, including during hands-free chat. Stop cancels the current turn. Previously completed actions remain in effect.

The agent starts in the Hermes/workspace directory inside ZeroWeight's user data. This is a working directory, not a sandbox. Tools have the app’s OS permissions. The selected chat credential and attached image go to the local Python agent. Tool results may be sent to the model. Integrations that require extra software, accounts or keys need separate setup. The desktop app runs interactive tasks and does not start a standalone gateway or cron service.

Turn the switch off and save for tool-free chat. Private sessions use a temporary Hermes profile per turn and skip memory and background review. Actions outside that profile, such as editing a document or using a service, can persist. Clearing chat history leaves the agent workspace and memory intact.

## Data, credentials and costs

The selected LLM provider receives up to 40 recent committed messages, a persona, uploads and any selected fresh or buffered snapshot. The selected ASR service receives audio while connected, including the short lead-in on wake. The selected TTS service receives cleaned reply text. Any request, even one canceled in progress, can incur costs. Data already sent cannot be recalled. Provider retention and pricing apply. Private mode only changes local history persistence. There is no automatic provider switching or speculative network traffic.

The app keeps the shared instructions stable across text, speech and visual turns. Long chats drop older messages in batches so the remaining prefix can be reused. [OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching) requests use a chat-specific routing key when available. [DeepSeek](https://api-docs.deepseek.com/guides/kv_cache/) handles prefix caching automatically. Claude API keys use the native [Messages API with prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching). Hermes manages its own provider cache markers. The local CLI controls its own caching. Cache eligibility, retention, write costs and discounts depend on the provider. Reusing an image can incur additional charges.

The app stores settings, positions and chat sessions as plaintext in Electron userData/companion.json. Keys use the system credential store under ZeroWeight Desktop. Manage provider keys in Settings → API Keys or edit a key in any feature tab. Each provider shares one key across features, including edits made before saving. Clear the dots and save to delete that key for every feature. Cancel discards edits. The Chat & vision, Voice and Microphone tabs select providers and methods independently. General controls the default character and privacy settings.

[ChatGPT plan sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) uses a local public client, PKCE, a short-lived loopback callback, verified identity and explicit plan permission. Select a model from the returned catalog. Browser credentials are encrypted by Electron safeStorage in connections.bin under userData. Disconnect clears the local credential and requests revocation for ChatGPT. Browser authorization and Disconnect take effect immediately. Save settings applies key changes and provider choices. Manual keys are checked on use.

For Claude subscriptions, install the current [official Claude Code CLI](https://code.claude.com/docs/en/setup). ZeroWeight checks its local sign-in and starts the CLI’s own browser login if necessary. If the browser does not open, run `claude auth login` in a terminal and reconnect. ZeroWeight saves only the connection preference. Disconnecting leaves the CLI signed in. Each message starts a new CLI process with recent conversation context and attached images. This route disables built-in tools, uses safe mode, requests no CLI session persistence and skips Hermes and the separate voice transcript editing request. CLI policies and plan limits still apply. Review [Anthropic’s terms for running Claude Code in products](https://code.claude.com/docs/en/legal-and-compliance) before distribution.

The direct speech integrations use API keys. Hermes can maintain its own memory and logs in the app profile. Conversation history is unencrypted, so use a private session for sensitive work. Remove keys and history before uninstalling if desired. Remove the app bundle or Windows unpacked folder after quitting. User data remains separate from the application files.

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
- `hermes_worker.py` hosts [Hermes AIAgent](https://github.com/NousResearch/hermes-agent/tree/7927b03e7f8790966cdc82a7cc921fbb63342622) with the core dependencies and Anthropic extra from its lockfile. `hermes.cjs` sends the current turn over private pipes, handles response streaming and relays approval and clarification prompts. Turns are capped at 60 iterations and 15 minutes. With Hermes Agent disabled, `worker.py` builds stateless requests in a restricted process and Electron streams provider SSE directly.
- `ui/core.mjs` and `ui/panel.mjs` own commits, retries, mode changes and revocation. Generation and sequence checks isolate late deltas. `ui/audio.mjs` owns per-stream IDs, input revisions, response ducking and the playback clock. `ui/mic.js` emits 10 ms mono PCM frames with sample counters. The panel normally batches 80 ms for ASR. The host queues up to 160 packets during the 12-second connection deadline. Output uses a 50 ms scheduling lead, bounded queued sources and smoothed analyser energy. Timing events drive captions when available. Hands-free uses Chromium echo control plus local WebRTC AEC3, noise suppression and VAD in a 48 kHz AudioWorklet. The avatar’s post-gain signal supplies the render reference. A waveform correlation check suppresses strong delayed matches before streaming. Real device delay and Bluetooth behavior remain unverified.
- `speech.cjs` handles provider-specific WebSocket messages. `scripts/trial.mjs` is replay-only and excluded from packaging. The production coordinator uses committed inference. Speculative transcripts cannot trigger tools.

## Speech playback

The main process writes incoming synthesized audio to a temporary file under the app’s temporary-speech directory. It removes the directory entry immediately where supported, then releases the file when playback ends, stops, fails or is replaced. The renderer keeps up to two seconds of audio scheduled. Each completed audio block makes room for more, including when the chat is hidden. This also applies to previews and private sessions. Microphone input is separate from this queue.

## Speech-driven avatar motion

Show the avatar and open Settings → Voice. Wait for **ONNX ready on CPU**, then select **Test connection & play sample** to see the provider sample animate the character. This test uses your TTS provider and can incur charges. Normal replies and Read aloud use the same animation path.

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
| Claude | Local Claude Code CLI with a subscription or Anthropic API key for Sonnet 4.6 | Live billing, tools and vision |
| DeepSeek | DeepSeek API key, DeepSeek Flash | Live billing, tools and vision |
| [Deepgram Flux](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot) | v2 listen, flux-general-en, start, update, eager end, resume, end | Stopping sends silence for endpoint evidence. Test early and late finals |
| [ElevenLabs Scribe](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/client-side-streaming) | v1 scribe_v2_realtime, hands-free VAD, partial and committed segments | Live commit boundaries and overlapping revisions |
| [Gemini Developer](https://aistudio.google.com/docs/live-api/live-transcribe) | v1beta gemini-transcribe-live-1, interim and final replacement, audioStreamEnd | Live final grouping and supported accounts. No Vertex auth |
| [Gemini 3.8 Flash TTS](https://ai.google.dev/gemini-api/docs/speech-generation) | Streaming Interactions API, 24 kHz mono PCM, one request per text segment | Live audio and latency |
| [Cartesia](https://docs.cartesia.ai/api-reference/tts/websocket) | Sonic 3, 2026-08-14, contexts, continuation, word timestamps and cancel | Voice access and timing continuity |
| [ElevenLabs speech](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-multi-stream-input) | v1 multi-stream-input, eleven_flash_v2_5, flush, close and character alignment | Voice support and relative timestamps |
| [Deepgram Aura](https://developers.deepgram.com/docs/tts-ws-flush) | v1 Aura 2 English (Thalia by default), Speak, Clear and Flush capped at 20 per minute | No word timestamps. Verify quotas and playback |

See [verification and release gaps](VERIFICATION.md) for actual measurements and scope.
