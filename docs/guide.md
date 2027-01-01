# ZeroWeight AI Desktop

Available for Macs with Apple Silicon or Intel, on macOS 13.4 or later, and for Windows x64. The packaged app includes four built-in characters (Mizune, Kinako, Yumi and Yukina) and the Hermes Agent runtime. The built-in characters and motion models are made by VTubify, a ZeroWeight AI product.

## Run the companion

Open `release/ZeroWeight AI-darwin-arm64/ZeroWeight AI.app`. For development, use `npm start`. No account or system Python is needed in the packaged app.

1. On first launch, setup walks through four steps: choose a companion, connect an AI service, choose between chat only and chat with tasks, and turn on voice. Connect with a ChatGPT plan or an API key from OpenAI, Claude or DeepSeek. Pasted keys are checked with a free request before they are saved. One Gemini or ElevenLabs key covers both listening and speaking. Voice can be skipped. A short tour follows. Replay it from **Settings → General → Quick tour**.

   Setup resumes at the last step if you quit partway. Later, if a connection is missing or rejected, only that step opens. Your message or microphone session continues once it is fixed. Problems in chat come with a button such as **Try again**, **Reconnect** or **Open system settings**.

2. Use the screen icon at the top right to switch between **Full window**, **Small window** and **Message bar only**, which grows to six lines and then scrolls, or to **Hide chat**. On Windows, hiding the chat minimizes it to the taskbar. Click the avatar or press Cmd/Ctrl + Shift + Space to reopen chat. Drag to move. The tray menu or a right-click on the avatar opens settings, shows or hides the companion, or quits. **Settings → General → Theme** offers Light, Dark or your system setting. Shift + Enter adds a line. Stop cancels the current reply. **New chat** asks which character to talk to, and the character stays fixed for that chat. **Settings → General → Default character** sets the first choice.

   Open **Settings → Characters → Add character** and select an `.oac` avatar (up to 100 MB). Check its name, add a personality and knowledge notes, pick an idle style, then choose a voice or keep the default. Under **Voice**, press play to hear the current voice or **Change** to pick another. If a service has no key yet, paste one right there. Select **Save character**. Click any character, including the built-in ones, to edit the same fields or replace its avatar. Saved edits apply to future replies in all chats with that character. Imported avatars are copied to the local app profile. The prompt and knowledge are sent to the chat provider with each request.

   Use **New chat** (Cmd/Ctrl + Shift + O) in the sidebar. Search titles and messages, or use the menu beside a chat to rename or delete it. The history button opens the sidebar in smaller windows. Switching chats stops the microphone, camera and current reply. Unsent drafts stay in memory for each chat until you quit. Existing per-character histories become separate chats on first launch.

3. For an English voice demo, add Deepgram and Gemini keys. The default speech provider is Gemini 3.8 Flash TTS. Built-in female characters use the Zephyr voice, and characters you add use Kore. Saved API keys appear as a fixed row of dots. Tap the microphone in the message field to start a hands-free conversation. Pauses send utterances automatically. Tap again to stop capture and return to typing. Use headphones for the first duplex trial. With TTS connected, a visible avatar speaks replies to both typed and spoken messages. Hide avatar stops playback and keeps chat open for silent replies. Show avatar restores speech on subsequent turns. Read aloud and the voice test are explicit playback requests and work even while hidden.

   While talking, choose **Hide chat** to leave just the avatar. This stops camera and screen sharing. Click the avatar to return or right-click it and choose **End hands-free** to stop. Closing the chat window with its system close button ends the session.

   The dot above the avatar is blue while connecting, orange when connected, gray when listening locally, and red while reconnecting. It disappears when hands-free mode is off. The tray tooltip also reports the current state.

   After 30 seconds without detected speech, the ASR connection closes. The microphone stays on. Local voice detection reconnects on speech, sending up to 300 ms of buffered audio followed by audio collected during connection setup. Tap the microphone to stop capture and keep any unsent transcript as a draft.

   In Settings → Voice, select a provider and enter its API key. In **Settings → Characters**, open a character and click **Change** under Voice to switch services, search and preview voices. ElevenLabs keys need the Voices (read) and Text to Speech permissions. Filter by system or custom voices, or use **Add voice** to enter an ID or clone a voice you have permission to use. Cloning sends recordings to the provider and creates the voice immediately, even if you cancel Settings. Gemini requires a separate consent recording. Provider fees and access limits may apply.

   To test the provider in **Settings → Voice**, click **Play a sample**. It uses the current fields, including unsaved changes, and sends a short sample phrase to that provider. Normal synthesis charges may apply. The test uses neither microphone nor chat model. Save settings to keep your selection.

   Under the microphone, choose the language you speak. **Auto-detect** is the default. In an empty chat the listening service works the language out by itself. Once a chat has messages, one small request to your AI service reads the language from them, shown as “Auto: Tiếng Việt”, and is repeated only as the chat grows. Pick a language yourself to override it. The choice is remembered for that chat. The list shows what the service selected in **Settings → Listening** understands. If you switch to a service without your language, it uses Auto-detect. Changing the language while listening reconnects at once.

   Tap the microphone again to stop and go back to typing. Words not sent yet stay above the message field, where you can edit or discard them.

4. While talking, tap the microphone to stop. Confirm that speech stops and any interim transcript appears separately. The stop button below the reply cancels it. While a finished message is spoken, its **Read aloud** button becomes **Stop speaking**.
   Use **+ → Pictures** or paste images at the cursor. Each attachment adds a numbered tag such as `[Image #1]`. Repeat a tag to refer to the same image. Remove the thumbnail or delete its last tag to detach it. The limit is five images per turn including a shared camera or screen image. JPEG, PNG, WebP and GIF files up to 20 MB each are converted to still JPEGs up to 1568 pixels on the long side. Retry can reuse the latest uploads during the session. Saved chat history retains text, attachment tags and source labels. Camera and screen snapshots are never replayed from history. Hermes and provider logs may retain images.

5. Use **+** to choose **Camera** or **Screen or window**. The first time, select **Start sharing**. The app checks typed and spoken requests locally for English and Vietnamese visual cues. It sends a fresh frame only for recognized visual requests or a short follow-up to one. Start a message with `/look` to explicitly include the current view. Choose **Stop sharing** to end the preview. For screen sharing, pick the display or window you want to share. Check the preview before sending. Once a reply arrives, the message label shows whether a camera or screen image was included. The app keeps the last three submitted camera or screen snapshots in memory for two minutes each. Stopping sharing ends capture immediately. A relevant follow-up can still send one buffered image, marked as an earlier view. Use `/recall` for the latest, or `/recall 2` and `/recall 3` for older images. **Forget pictures** clears the buffer. Starting a new share, switching chats, opening settings, hiding chat, locking or quitting also clears it. After expiry, only the saved description and attachment label remain in chat history. Your selected chat model must support images. Hiding chat or switching to Input only stops sharing.
6. Enable **Private session** in General to use temporary chats. Leaving private mode discards those chats and restores your saved conversations. Quit via the tray. Reopen and verify no microphone or camera starts.

## Memory and relationships

Each character keeps their own memories of you and their own relationship with you. Both carry over to new chats with that character. Chat messages do not.

The hearts beside a character's name show a score from 0 to 100, with five levels: Just met, Getting to know you, Friend, Close friend and Best friend. Each level changes how the character behaves, starting with asking your name. Talking, sharing something new and warm moments raise the score, up to 12 points a day. Unkindness lowers it. Time away does not. Click the hearts and choose **Memories** to search what the character remembers, forget single items or start over.

A feeling stays on the character's face for as long as it would on a person's. Surprise is a flash. Joy, shyness or worry lingers for about a minute after a reply, sadness and anger for two or three, then fades. If you truly hurt a character, they keep a private note and stay upset, in their face and tone, until you make up. It ends by itself after a day, they never stop helping, and they don't write first meanwhile. The relationship card says what happened. Private sessions don't keep it.

Characters can also write first. `desktop/reach.cjs` checks every minute, on this computer and without any request, whether a message would be welcome: you have been at the computer for a few minutes, nothing else is going on, it is outside quiet hours, and the daily limit for everyone together has room. Unanswered messages wait longer each time and stop after three until you write again. Characters with a reason, such as a planned follow-up, a morning hello or a few days apart, are shortlisted by personality and closeness. If there are several, one small request to your AI service picks one or nobody. The manager sees names, personalities, relationship levels and earlier messages of this kind, but no memories. The chosen character then writes from their own memory and the end of their latest chat, or passes. Change this in **Settings → General → Companions write first**, or per character under **Writes to you first**.

Characters save memories by writing short private notes at the end of a reply, so no extra request is made. Notes are removed before the reply is shown or spoken. Ask one character to check with another and the app sends that question to the other character, who answers from their own personality and memory. This takes two extra requests. Questions about the app load the built-in guide in the same way, which takes one. Private sessions neither use nor change memories and relationships.

## Replies, reactions and timing

A reply can arrive as several chat bubbles. Retry repeats the original question and replaces the whole turn. Read aloud replays one bubble. Speech starts as soon as the first sentence is written, and each later sentence follows as it arrives. ElevenLabs plays the first sentence, then sends the rest. Before a task uses a tool, the character is asked to say in its own words what it is about to do. The app never writes lines for a character, so a model may sometimes start without one. Expand **Thinking** or **Activity** to see elapsed time, tool steps and their status. Browser step captions are supplied by the agent. Raw tool input and output are excluded from this view.

In regular chats, Hermes opens a visible Chromium window with a separate profile. Follow-up browser requests in the same chat reuse the window. Close it yourself when finished. The default idle timeout is 12 hours since the last browser tool call. Quitting the app or switching to private mode can also close the window. Private chats use temporary browser sessions. If you already have a custom Hermes config, its browser settings take precedence.

Talk sends the raw transcript immediately. Its system prompt asks the model to interpret sound-alike words in context and clarify important ambiguities. After the first tool event or reply text, a separate editing request sends the transcript and up to 600 characters each from the previous two messages to the selected chat provider. This can incur an extra model charge. The editor receives no image or tools. Accepted corrections update the displayed question and future conversation history only. If editing fails, times out or a new turn starts first, the original wording stays in place.

Each character has an **Idle style** in **Settings → Characters**: Balanced, Calm, Energetic, Playful, Sleepy, Cool, Elegant or Dreamy. It shapes how they look around, sway, fidget and blink between replies. Speech, moods and listening take over while they last. The styles are defined in `ui/idles.mjs`.

In **Settings → General**, choose **Off**, **Subtle**, **Natural** (default), or **Expressive** for expressions and gestures. The chat model can attach a cue such as `[curious:tilt]` to a new message. The app removes recognized cues from speech and chat, and plays each gesture as its message starts. The speech motion model still drives lip sync, blinks and head motion.

The panel’s Performance API records the latest `voice-end-to-playback` measure. It estimates the time until the first model reply plays from local voice detection and the audio clock, excluding acoustic device calibration.

## Hermes Agent

**Settings → General → Do tasks on this computer** controls Hermes Agent. First-time setup asks before the first message. Existing profiles keep their setting. Text and Talk can use Hermes tools, including terminal commands, file edits and delegation. The chat header shows the current tool. Hermes can pause for a question or request one-time approval for a sensitive command. Ordinary operations can run without prompting, including during hands-free chat. Stop cancels the current turn. Previously completed actions remain in effect.

The agent starts in the Hermes/workspace directory inside ZeroWeight AI's user data. This is a working directory, not a sandbox. Tools have the app’s OS permissions. The selected chat credential and attached image go to the local Python agent. Tool results may be sent to the model. Integrations that require extra software, accounts or keys need separate setup. The desktop app runs interactive tasks and does not start a standalone gateway or cron service.

Turn the switch off and save for tool-free chat. Hermes’s own memory and session search are off, because all characters would share them. Private sessions use a temporary Hermes profile per turn and skip background review. Actions outside that profile, such as editing a document or using a service, can persist. Clearing chat history leaves the agent workspace and memory intact.

## Data, credentials and costs

The selected LLM provider receives up to 40 recent committed messages with the local date and time they were sent, a persona, uploads and any selected fresh or buffered snapshot. The selected ASR service receives audio while connected, including the short lead-in on wake. The selected TTS service receives cleaned reply text. Any request, even one canceled in progress, can incur costs. Data already sent cannot be recalled. Provider retention and pricing apply. Private mode only changes local history persistence. There is no automatic provider switching or speculative network traffic.

Drag pictures and files anywhere onto the chat window, paste them, or use +. A message takes up to five. Text, code and PDF files are read on this computer and their text is sent to the AI service, up to 100,000 characters per file. Recordings are sent to the selected listening service, which returns a transcript. Gemini recordings are uploaded to Google’s temporary file store and deleted afterwards. Other files, such as Word documents, are opened by Hermes from their location, so they need **Do tasks on this computer**. File contents stay in memory for follow-up questions and are not saved with the chat. Only file names are saved. The Message bar only view takes text only.

Replies use the lowest thinking level the model accepts so they start quickly. When a task uses a tool, the rest of that task runs at medium. DeepSeek treats medium as high. OpenAI API keys use GPT-6.1 Terra, and a new ChatGPT sign-in starts with it when the plan offers it. Terra replies without thinking first.

The app keeps the shared instructions stable across text, speech and visual turns. Long chats drop older messages in batches so the remaining prefix can be reused. The prompt runs from shared rules to the character, then the relationship and memories. The last part stays fixed during a chat and is refreshed in a new chat, after an hour of quiet, when older messages are dropped, when the relationship level changes or when something is forgotten. [OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching) requests use one routing key per character, so new chats reuse the cached character prompt. [DeepSeek](https://api-docs.deepseek.com/guides/kv_cache/) handles prefix caching automatically. Claude API keys use the native [Messages API with prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching). Hermes manages its own provider cache markers. Cache eligibility, retention, write costs and discounts depend on the provider. Reusing an image can incur additional charges.

The app stores settings, positions, chat sessions, memories and relationships as plaintext in Electron userData/companion.json. On macOS, keys are in userData/keys.json, unencrypted and readable only by the current user, because the Keychain can ask for the computer password. On Windows, they are in Credential Manager under ZeroWeight Desktop. Manage provider keys in Settings → Saved keys or edit a key in any feature tab. Each provider shares one key across features, including edits made before saving. Clear the dots and save to delete that key for every feature. Cancel discards edits. The AI service, Voice and Listening tabs select providers and methods independently. General controls the default character and privacy settings.

[ChatGPT plan sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) uses a local public client, PKCE, a short-lived loopback callback, verified identity and explicit plan permission. Select a model from the returned catalog. On macOS, browser credentials are in userData/accounts.json, with the same protection as keys.json. On Windows, Electron safeStorage encrypts them in connections.bin. Disconnect clears the local credential and requests revocation for ChatGPT. Browser authorization and Disconnect take effect immediately. Save settings applies key changes and provider choices. Keys pasted during setup are checked first. Keys edited in Settings are checked on use.

Claude uses an Anthropic API key. Claude plan sign-in isn’t offered because [Anthropic’s terms](https://code.claude.com/docs/en/legal-and-compliance) restrict it in third-party apps.

The direct speech integrations use API keys. Hermes can keep its own skills and logs in the app profile. Conversation history is unencrypted, so use a private session for sensitive work. Remove keys and history before uninstalling if desired. Remove the app bundle or Windows unpacked folder after quitting. User data remains separate from the application files.

Example non-secret configuration, entered through Settings

```json
{
  "character": "mizune",
  "llm": "OpenAI",
  "methods": { "llm": "key", "tts": "key", "asr": "key" },
  "asr": "Deepgram",
  "tts": "Gemini",
  "voices": { "Gemini": "Kore" },
  "patient": false,
  "hermes": true,
  "incognito": false
}
```

## Build and verify

For standalone tests, follow the [quick start](../README.md#start-contributing). The characters, engine and motion models are in this repository. Setup downloads Python and Hermes. To build with your own files, export these variables before building.

| Variable           | Required directory contents                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZW_MODELS_DIR`    | A folder for each built-in character with its `.oac` and `.cover.webp`, such as `yumi/yumi.oac` and `yumi/yumi.cover.webp`. Defaults to `models/` |
| `ZW_ANIMATION_DIR` | Animation project with `render/` and `checkpoints/`. Defaults to `animation/`                                                                     |

Use Node 22.12 or newer, npm, Git, uv and [Rust](https://rustup.rs) 1.88 or newer. The first developer setup downloads the pinned build inputs, and each build compiles the speech motion program. No first-chat installer runs.

```sh
npm ci
npm run setup
npm test
npm run test:motion
npm run test:integration
npm run replay
npm run smoke
npm start
npm run package
```

Setup fetches pinned Hermes sources and CPython. The ordinary build uses the local inputs. The packaging step may download Electron. Set ELECTRON_ZIP_DIR to the directory containing the matching official runtime archive to package offline. Build on each native OS in a separate workspace. Packaging replaces the generated output for that target.

- macOS arm64 produces `release/ZeroWeight AI-darwin-arm64/ZeroWeight AI.app`. For an isolated offline check run `"release/ZeroWeight AI-darwin-arm64/ZeroWeight AI.app/Contents/MacOS/ZeroWeight AI" --smoke`. Sign nested Python libraries, native modules and Electron helpers before the outer bundle with hardened runtime and appropriate camera and audio entitlements. Notarize and staple before distribution.
- On an Apple Silicon Mac, `npm run package:intel` and `npm run package:win` build for Intel Macs and Windows. `scripts/runtime.mjs` fetches Python and the libraries for that system and stops if one is missing. For Intel it compiles `cryptography`, which no longer publishes Intel Mac builds. Rosetta can run most of `--smoke` on the Intel app, but it pauses JavaScript for up to a second at a time, so the speech motion step times out there. Check that step on a real Intel Mac.
- Windows x64 should produce `release/ZeroWeight AI-win32-x64/ZeroWeight AI.exe`. Run with `--smoke` on the target machine. Check native keyring loading, bundled Python paths, GPU acceleration, transparent mouse forwarding and media privacy settings before creating and signing an installer. No signed installer has been produced.
- Smoke creates an isolated temporary profile. It uses the actual renderer, packaged Python transport and simulated model deltas. It makes no paid calls. Development smoke also saves two local UI screenshots in .build.
- Optional paid transport checks use only the selected provider. Set ZW_TEST_KEY privately in the test environment and ZW_TEST_VOICE for Cartesia or ElevenLabs output. Run `node scripts/live.mjs Deepgram mic --allow-billing` or `node scripts/live.mjs Cartesia out --allow-billing`. The input check sends silence and verifies the socket stays open briefly. The output check requests a fixed sentence and counts PCM without playback. These do not establish recognition accuracy or conversational latency.

## Release an update

The app checks for a new version 10 seconds after launch and every six hours. People can also use **Settings → General → Check for updates**. Update checks fetch one public JSON file and send no account or chat data.

1. Raise `version` in `package.json`.
2. On an Apple Silicon Mac, run `npm run release`, `npm run release:intel` and `npm run release:win`. All three are built on that Mac. Nothing is uploaded.
3. Upload every file in `release/updates` to one GitHub release and mark it as the latest. The script prints the command once all three are present and both macOS DMGs are notarized. A release without one platform's files stops update checks on that platform.

| File                            | Purpose                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| `ZeroWeight-Mac-*.dmg`          | First install on macOS. Installer names never change, so website links keep working |
| `ZeroWeight-<version>-*.zip`    | macOS update                                                                        |
| `ZeroWeight-Windows.exe`        | First install and update on Windows. Its `.blockmap` makes later updates smaller    |
| `latest.yml`                    | Hash that the Windows updater checks before installing                              |
| `update-<platform>-<arch>.json` | Version that the app checks                                                         |

On macOS, automatic installs work only when both the installed app and the update are signed with the same Developer ID. The app must be in a writable folder such as Applications. On Windows, they work for copies installed with the installer. The update downloads in the background with its progress shown above the chat and in Settings, and people choose when to restart. On macOS, a download that stops partway continues from there next time. Each system deletes the old version when the new one is installed. Windows also keeps one copy of the latest installer, which the next update replaces. If they quit first, it installs then. Other builds show **Download update**, which opens the release page.

The Windows installer is unsigned until a Windows code signing certificate is available, so SmartScreen warns on first install. An Apple certificate cannot sign it.

| Variable                           | Purpose                                                                                         |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| `ZW_SIGN_IDENTITY`                 | Developer ID Application identity. Signs with hardened runtime and `scripts/entitlements.plist` |
| `ZW_NOTARY_PROFILE`                | Keychain profile created with `xcrun notarytool store-credentials`                              |
| `ZW_UPDATE_FEED`, `ZW_UPDATE_PAGE` | Override the update folder and download page baked into a build                                 |
| `ZW_DOWNLOAD_BASE`                 | Override the ZIP location written to the JSON file                                              |

The defaults in `package.json` point to this repository's latest GitHub release. The app sends no token, so releases must be publicly readable. If the repository stays private, host the two files elsewhere and set the variables above. Builds without this updater cannot update themselves. Install the first version that includes it by hand.

## Architecture and boundaries

The sibling engine at 1186a4d36041ad289bcd267662ef02f46d0976c6 supplies TypeScript source, not a native Rust ABI. The engine uses WebGL2, so Electron 45.7.0 hosts the existing renderer and Web Audio with isolated sandboxed windows. A temporary listener on 127.0.0.1 receives browser authorization callbacks only. The single chat panel coordinates turns. The main process owns windows, OS credentials, persistence and sockets. The host only accepts provider choices from a fixed list. The preload exposes scoped event, update and request channels. The renderer has no direct shell access.

- `scripts/build.mjs` loads the engine packages from `engine/packages` and copies an .oac and cover for every character in `desktop/characters.cjs` from `models/`. Their personalities live in `desktop/personas.cjs`. `desktop/companion.cjs` holds the hidden prompt every character shares, `desktop/bonds.cjs` the memories and relationship levels, `desktop/notes.cjs` the private note parser and `desktop/skills/zeroweight/SKILL.md` the app guide characters look up. `desktop/legacy.cjs` replaces unedited older personalities in saved profiles. Exported .oac files can hold the original upload under source/, so remove that before adding one. `ui/avatar.js` calls readOac, new Avatar, new AvatarView with null background, whenReady, setParameter, update and render. The runtime clamps known parameters. HeadRoll, HeadPitch, GazeY, MouthForm and MouthOpen are driven alongside engine behaviors. WebGL framebuffer alpha drives native ignore-mouse toggling. Hidden windows skip drawing. The overlay is separate from the focusable chat panel.
- `hermes_worker.py` hosts [Hermes AIAgent](https://github.com/NousResearch/hermes-agent/tree/7927b03e7f8790966cdc82a7cc921fbb63342622) with the core dependencies and Anthropic extra from its lockfile. `hermes.cjs` sends the current turn over private pipes, handles response streaming and relays approval and clarification prompts. Turns are capped at 60 iterations and 15 minutes. With Hermes Agent disabled, `worker.py` builds stateless requests in a restricted process and Electron streams provider SSE directly.
- `ui/core.mjs` and `ui/panel.mjs` own commits, retries, mode changes and revocation. Generation and sequence checks isolate late deltas. `ui/audio.mjs` owns per-stream IDs, input revisions, response ducking and the playback clock. `ui/mic.js` emits 10 ms mono PCM frames with sample counters. The panel normally batches 80 ms for ASR. The host queues up to 160 packets during the 12-second connection deadline. Output uses a 50 ms scheduling lead, bounded queued sources and smoothed analyser energy. Timing events drive captions when available. Hands-free uses Chromium echo control plus local WebRTC AEC3, noise suppression and VAD in a 48 kHz AudioWorklet. The avatar’s post-gain signal supplies the render reference. A waveform correlation check suppresses strong delayed matches before streaming. Real device delay and Bluetooth behavior remain unverified.
- `speech.cjs` handles provider-specific WebSocket messages. `scripts/trial.mjs` is replay-only and excluded from packaging. The production coordinator uses committed inference. Speculative transcripts cannot trigger tools.

## Speech playback

The main process writes incoming synthesized audio to a temporary file under the app’s temporary-speech directory. It removes the directory entry immediately where supported, then releases the file when playback ends, stops, fails or is replaced. The renderer keeps up to two seconds of audio scheduled. Each completed audio block makes room for more, including when the chat is hidden. This also applies to previews and private sessions. Microphone input is separate from this queue.

## Speech-driven avatar motion

Normal replies and Read aloud animate the visible avatar. Until the motion model is ready, or if it cannot start, the lips still follow the sound.

The build copies VTuberAI’s distilled audio encoder, motion generator, style and style presets from `animation/checkpoints/` and compiles `animation/worker/`. It bundles `animation/render/retarget.ts` and its blendshape helpers. `engine/` holds the parts of the VTubify engine that the app uses, without its Live2D exporter. The motion models are ZeroWeight AI's own. Check the license of any new third-party dependency before release.

- `animation/worker/` is a small Rust program that runs the models with onnxruntime 1.23.2, the last release with Intel Mac builds. It matches the original Python to within 0.00001 on the uncompressed models. It uses two intra-op threads and one inter-op thread per sequential ONNX session. Both sessions must report only CPUExecutionProvider. ONNX telemetry is disabled. WebGL2 still draws the avatar.
- `ui/motion.mjs` sends short windows of scheduled speech samples through private IPC. The worker resamples to 16 kHz and returns 25 fps frames with 52 blendshapes, quaternion and translation. No microphone, camera, provider credentials or transcript enter this worker. Audio and generated frames stay in memory.
- `motion.cjs` maps finalized and provisional frames into OAC parameters with a rolling three-second history. Frames follow the output clock and scheduled buffer boundaries. Early previews cover model lookahead. If frames are unavailable, the mouth keeps moving with the sound without waiting for inference.
- `ui/lips.mjs` shapes the mouth from three sources. Loudness opens and closes it, vowel color in the audio makes it wide, open or round, and the motion model adds 15% of the opening and 30% of the shape, only while there is sound. ElevenLabs and Cartesia also send letter or word times, which refine the shape and close the lips on m, b and p.
- `ui/performer.mjs` decides every frame's pose. Speech follows the generated motion, and idling, listening, thinking, blinks, gestures and moods are improvised. The rig's waist is fixed, so generated head movement is also applied to the whole body (`moveBody`). A running three second average is subtracted from that movement, which keeps long replies centered. While listening, the character returns to the middle and idles there.
- Emotion cues pick the motion model's own delivery (`neutral`, `happy`, `sad` or `angry`) and add a matching expression. Its `surprise` delivery is unused because it holds the mouth open. The idle techniques (smooth noise, eyes leading the head, irregular blinks, occasional gestures) were informed by the MIT-licensed [deepseek-chan-plugin-for-dsh-with-KR](https://github.com/noire113-dev/deepseek-chan-plugin-for-dsh-with-KR). No code or assets were copied.

## Provider matrix

The direct speech rows target English and the providers' default public endpoints. No regional residency is asserted. Input is mono signed PCM16 at 16 kHz and output is mono PCM16 at 24 kHz. The wire contracts have fake-transport tests only. Live model availability, entitlement, regional limits and cross-provider combinations need verification.

| Service                                                                                                                     | Wire contract and implemented behavior                                                                    | Remaining checks                                                         |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| OpenAI                                                                                                                      | GPT-6.1 Terra via API key or authorized ChatGPT catalog model, both via Responses, text and optional JPEG | Live text and visual response, quota and latency                         |
| Claude                                                                                                                      | Anthropic API key for Sonnet 4.6                                                                          | Live billing, tools and vision                                           |
| DeepSeek                                                                                                                    | DeepSeek API key, DeepSeek Flash                                                                          | Live billing, tools and vision                                           |
| [Deepgram Flux](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot)                                            | v2 listen, flux-general-en or flux-general-multi-v1.5, start, update, eager end, resume, end              | Stopping sends silence for endpoint evidence. Test early and late finals |
| [ElevenLabs Scribe](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/client-side-streaming)      | v1 scribe_v2_realtime, hands-free VAD, partial and committed segments                                     | Live commit boundaries and overlapping revisions                         |
| [Gemini Developer](https://aistudio.google.com/docs/live-api/live-transcribe)                                               | v1beta gemini-transcribe-live-1, interim and final replacement, audioStreamEnd                            | Live final grouping and supported accounts. No Vertex auth               |
| [Gemini 3.8 Flash TTS](https://ai.google.dev/gemini-api/docs/speech-generation)                                             | Streaming Interactions API, 24 kHz mono PCM, one request per text segment                                 | Live audio and latency                                                   |
| [Cartesia](https://docs.cartesia.ai/api-reference/tts/websocket)                                                            | Sonic 3, 2026-08-14, contexts, continuation, word timestamps and cancel                                   | Voice access and timing continuity                                       |
| [ElevenLabs speech](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-multi-stream-input) | v1 multi-stream-input, eleven_flash_v2_5, flush, close and character alignment                            | Voice support and relative timestamps                                    |

See [verification and release gaps](VERIFICATION.md) for actual measurements and scope.
