# ZeroWeight Desktop • Implementation specification
Windows and macOS | v1 | 13 December 2026

## Product contract

Build a free floating VTubify companion with ZeroWeight Agent built in, powered by Hermes. A user can type, talk, or switch between them within the same conversation. The companion should listen patiently, react while listening, answer promptly and yield naturally. Prioritize conversational quality over autonomous features. No ZeroWeight account, checkout, credit system or separate Hermes install required.

Start by inspecting the repository, VTubify runtime ABI, existing builds, supported animation parameters, audio facilities and Hermes revision. Document actual interfaces and gaps. Reuse the renderer and assets. Never invent a VTubify SDK method or substitute a static sprite for a working integration. If blocked, isolate the gap behind a tested adapter and continue with replay fixtures. All timing values below are starting hypotheses or release targets, not measurements.

## 1 • What users can do

| Input | Default reply | Permissions and costs |
|---|---|---|
| Type in chat and press Enter | Streaming text | Only a configured language model. No audio devices, speech keys or camera required |
| Hold to talk | Spoken response with synchronized captions | Microphone and ASR. Release proposes end of turn. Support text replies without TTS |
| Hands-free conversation | Spoken response with synchronized captions | Explicit start and stop. Keep listening through playback for interruption |
| Read aloud | Play a selected text answer | TTS only. Never open the mic |

Default to text on first launch. Remember output preferences separately for typing and talking. Expose Text / Talk, push-to-talk / hands-free, speaker, mute, stop reply, camera and settings from the companion panel. Speech output can be disabled independently. Never start capturing on launch, restart, unlock or wake. Speech enrollment and camera access are skippable. Show which external provider receives each modality and that usage can incur charges, including discarded drafts.

- Click character to open chat, drag to reposition, right-click or use tray/menu bar for preferences, hide, show and quit. Prevent dragging from sending clicks. Accessible keyboard shortcut opens a focusable panel. Overlay never steals focus during ordinary speech. Empty pixels pass clicks to underlying apps. Preserve position per monitor and recover off-screen windows.
- Chat supports Shift+Enter, IME composition, selectable messages, retry, editable unsent draft, scrolling and a visible stop button. Show interim ASR in a separate live line. Replace revisions in place. Never overwrite a typed draft. Show source and interrupted status. Switching modes keeps the same history, character and active task.
- Starting to type does not interrupt. Sending text immediately supersedes pending spoken replies and stops audio. If speech is still uncommitted, pause capture and preserve its transcript as a separately reviewable unsent draft. Never auto-merge or silently send it. Switching to Text closes capture and ASR immediately. Switching mid-reply can continue the same text stream silently. No duplicate inference.
- Missing mic, invalid key, unsupported locale or disconnected speech service must leave text chat usable. On TTS failure finish in text. On ASR failure offer a reviewable draft. Never silently switch vendors.

## 2 • Application boundaries

One shared codebase. Prefer Rust for the host, windowing and audio if compatible with the existing runtime. Use native platform adapters for overlay hit testing, focus, permissions and packaging. Use winit/wgpu only if the renderer needs them. Avoid an extra web or game engine. Keep windows close to character bounds, throttle idle rendering, suspend when hidden. Profile before choosing UI libraries.

Ship a pinned, private Hermes runtime and required dependencies for each target, including Python if needed. Start asynchronously on panel open or conversation entry. No system Python, WSL, terminal setup or dependency downloads on first chat. Test Windows x64 and macOS arm64 on clean machines first. Report architecture coverage separately. Keep the avatar and chat responsive on agent startup or crash.

| Owner | Responsibility |
|---|---|
| Host session coordinator | Sole writer of turn state, permission state, user-visible history and playback ownership |
| VTubify adapter | Map listening, thinking, speaking, expression, gaze, nod and mouth control to actual model capabilities |
| Audio worker | Device capture, echo cancellation, resampling, speech activity, playback clock and immediate stop |
| Provider adapters | External ASR/TTS streaming, capability negotiation, backpressure, timeouts, cancellation and billing counters |
| ZeroWeight Agent | Hermes-backed persona, context, response streaming, tool planning and confirmed tasks |
| Vision worker | Permission-bound fresh snapshots for an explicitly enabled vision model |

Use private stdio IPC with versioned messages and bounded queues, or authenticated loopback restricted to the current session. Never expose a general-purpose Hermes server to the LAN. Isolate the profile from any personal Hermes installation. Child exits with host. Deny arbitrary shell, filesystem, browser and skill access by default. Give tools narrow capabilities and explicit approval for consequential actions. Treat content from tools and camera as untrusted data.

Keep one canonical transcript per character and conversation, with atomic commits keyed by turn ID. Map it into Hermes explicitly. Avoid duplicate automatic session writes. Persist only committed text and settings locally, with history deletion and private-session controls. Never store raw speech, camera frames or speculative text in durable history. Store keys in Keychain or Windows Credential Manager. Use authorized model credentials only. Do not extract ChatGPT or Claude session tokens.

## 3 • Provider contract

External recognition and synthesis only. No local speech recognition, voice generation, downloaded speech models or OS speech fallback. Local echo cancellation, signal processing, activity detection and animation analysis are allowed. Start with Deepgram Flux + Cartesia for a supported locale, then implement all rows. Providers are independent selectors. No requirement to sign up for all four.

| Adapter | Required behavior |
|---|---|
| Deepgram ASR | Flux start, update, eager end, resumed speech and end events. Fall back to coordinator timing if eager events are unavailable |
| ElevenLabs ASR | Scribe Realtime partial and committed segments. Test manual and automatic commit separately |
| Gemini Transcribe Live ASR | Gemini Developer API live transcription, 16 kHz mono PCM, interim replacement and final segments. Verify gemini-transcribe-live-1 at implementation. Keep Vertex/Cloud model IDs and auth separate |
| Cartesia TTS | Sonic streaming WebSocket with unique context per utterance, text continuations, termination and cancellation. Request timing data where supported |
| ElevenLabs TTS | Multi-context streaming, explicit close/flush per utterance, alignment when available. Verify selected voice/model supports streaming |
| Deepgram TTS | Aura streaming with Speak, Flush and Clear. Respect flush limits, isolate late frames from cleared streams |

Check current official docs before coding. Pin tested SDK/API versions and record model, language, sample format, timing events, limits and region in a capability table. Do not treat provider segment finalization as a universal conversational endpoint. Expose only supported combinations. Use fake transports for CI and opt-in live tests with user-provided keys. Never put secrets in logs or installers.

## 4 • Turn protocol

Define the following internal messages independent of vendor payloads. Every event includes a monotonic timestamp, session ID, turn ID, generation ID, sequence number and source. Include transcript revision and audio sample offsets where applicable.

~~~text
Input     TextSubmitted | SpeechStart | SpeechStop | Partial | SegmentFinal
          EndLikely | SpeechResumed | EndConfirmed | Stop | DeviceLost
Agent     DraftDelta | SpeakableClause | ToolProposal | Action | Done | Error
Audio     Chunk | Alignment | PlaybackStarted | PlayedThrough | Drained
Control   Cancel | Commit | CameraRevoked | ModeChanged | TaskResult
~~~

Use independent input, response and playback states. Listening remains possible while speaking. The coordinator serializes decisions. Bump the generation before cancelling workers. Check generation on every callback and again inside the audio sink. Reject stale, duplicate or reordered chunks, including after disconnect and reconnect. Bound every queue. Never block a real-time audio callback on locks, network, inference or disk.

TextSubmitted bypasses endpointing, commits once and starts normal generation immediately. Speech has separate candidate and commit stages. Keep background tasks independently addressable. Interrupting speech stops the reply, not an already authorized external action. Expose task status and explicit task cancellation. Never retry an uncertain side effect without reconciliation.

## 5 • The real-time conversation loop

### Capture and playback

Process 10 ms audio frames with monotonic sample counters. Feed the exact rendered output to acoustic echo cancellation, including backchannels. Calibrate device delay and handle clock drift. Keep 200 ms of volatile microphone pre-roll only in active listening mode. Send continuous audio where required by the endpoint model. Resample once per boundary. Use bounded jitter buffering starting near 50 ms, tuned from underruns. Handle speaker, headset, Bluetooth, unplug and sleep transitions. Mute stops capture and transmission and clears pre-roll. If echo isolation fails, offer push-to-talk.

Warm the agent, static persona prompt and provider connections when the user enters Talk. Respect provider idle timeouts and cost. Never keep a paid microphone session open in Text. Precompute a bounded conversation summary outside the critical path. Fetch relevant memories concurrently from a read-only snapshot. Avoid waiting for nonessential retrieval. Freeze the prompt context for a candidate.

### Predicting the floor

Use speech activity for immediate reaction and provider turn evidence for when to answer. Maintain a rolling estimate of user continuation using pause duration, recent speaking rate, unfinished clauses, corrections, prosodic cues when reliable, and provider confidence. Learn typical within-turn pauses per session with a bounded moving average. Do not assume English punctuation or stable interim confidence across languages.

| Signal | Initial policy to validate |
|---|---|
| Speech onset | Show listening immediately. Cancel any tentative endpoint |
| EndLikely or stable plausible clause after ~150 ms quiet | Start one speculative draft if eligible |
| Strong provider turn end | Commit if current, user still silent and transcript complete. Avoid a second fixed silence delay |
| No semantic endpoint | Start near 400 ms quiet for complete clauses, extend to 800–1200 ms for hesitation or unfinished lists. Ask for clarification if needed |
| Push-to-talk release | Request finalization immediately, allow bounded final transcript wait. On timeout offer draft review |
| New speech before commit | Reopen same turn, invalidate draft and buffered audio. No response leaks |

Ignore empty segments and background noise. Do not answer every final segment. Track provider segment boundaries separately, assemble the full utterance and deduplicate overlapping spans. Handle delayed finals by revision, never by appending a second user message. Add a patient mode for long pauses.

### Speculation without accidental actions

Use an isolated inference path within ZeroWeight Agent. Inspect the pinned Hermes code for a genuinely stateless generation hook. If unavailable, implement a minimal provider streaming adapter sharing the same persona and immutable context. Never send partial transcripts through a normal tool-enabled, stateful Hermes run. If isolation is unproven, disable speculation and run the committed path.

~~~text
on_likely_end(snapshot):
    if speculative_budget_available and snapshot.is_plausible:
        key = digest(full_text, language, context_version, vision_version,
                     persona_version, model, voice, output_mode)
        draft = start_read_only_generation(key, snapshot, tools_disabled)
        optionally synthesize first safe clause into private memory

on_resume_or_meaningful_revision():
    invalidate_generation()
    cancel_remote_work_and_discard_buffers()

on_commit(final):
    commit_user_once(final)
    if draft.key matches final snapshot and draft is conversational:
        promote existing stream and release matching buffered audio
    else:
        drop draft and start committed agent run
~~~

- Match conservatively. Only normalize whitespace and equivalent Unicode. Preserve negation, digits, names, question marks and language changes. A new image, task result, user input or permission change invalidates affected candidates.
- Before commit forbid audible output, displayed answer text, durable writes, tools, scheduled jobs and external actions. Only approved inference providers may receive candidate data. Speculative calls can cost money. Disclose this and provide Off / Text draft / Text + voice draft. Start with text drafts for opted-in low-latency sessions. Limit to one concurrent draft and two attempts per user turn. Cap speculative synthesis to one short clause. Disable on high waste, throttling or unsupported cancellation.
- A draft requiring tools becomes a proposal only. After commit revalidate intent and permission through Hermes. Never claim a result before a task returns. Allow a brief truthful acknowledgement for genuinely slow work, then continue listening. Report acknowledgement and answer latency separately.
- Keep ordinary replies short and conversational. Stream complete thought groups to TTS as soon as pronounceable. Avoid splitting names, currency, abbreviations, URLs or numbers. Never speak Markdown, tool JSON, hidden reasoning or animation tags. Start with a short meaningful clause and keep later chunks long enough for natural prosody. Compare chunk policies against full-sentence synthesis.

### Interruptions and backchannels

When the user speaks during playback, immediately lower volume after credible near-end speech detection. Use echo residual, duration, transcript, conversational context and explicit stop phrases to distinguish a takeover from a listener cue. Never wait for an ASR final to honor Stop or mute.

- True takeover or explicit “stop” → close local playback gate, fade over 10–20 ms, flush queued PCM, reset mouth, cancel model and synthesis, preserve incoming speech from onset. Record only what was heard in voice-only context. If a full answer was already shown in chat, distinguish visible text from the heard prefix. Use played alignment or the last fully played clause, never guessed words.
- Brief “mm-hm” during an explanation → duck and resume smoothly from the same audio cursor if evidence indicates encouragement. A short “no” or “wait” can be a real interruption. “Yes” after a direct question may be an answer. Use context rather than duration alone.
- Cough or keyboard tap → restore audio without restarting the sentence. Bound tentative playback to prevent a backlog. If uncertain, pause briefly and prefer yielding to sustained speech.
- While the user tells a story, prefer a nod or attentive gaze. Test a quiet, language-matched listener sound only at a plausible continuation pause after several seconds of speech. Begin with at most one per 15 seconds, never on consecutive opportunities. Skip direct questions, uncertain pauses, sensitive topics, numbers, dictation or imminent response. Drop late cues. No synthetic agreement with factual claims.
- Audible listener cues use the selected external TTS voice only. Keep a separate interruptible audio lane, mutually exclusive with the main answer. No persistent caching without permission from the provider. Never insert cues as new conversation turns. Let users disable them. For slow responses prefer a thinking gesture over repetitive filler.

### VTubify synchronization

Drive mouth motion from played audio samples, not network arrival. Map supported visemes or aligned phonemes when available, otherwise use smoothed PCM energy. Keep eyes, breathing and posture independent. Blend into attentive listening at voice onset, a subtle thinking pose during committed work and speech at first audible playback. Stop the mouth on mute, cancellation, underrun or playback completion. Allow only validated character actions, clamp weights and return to neutral. Do not block audio waiting for animation.

## 6 • Optional eyes

Camera and screen sharing default to off in both Text and Talk. Let the user select a camera, screen or window. Explain that the selected chat model receives the images and needs vision support. Require OS permission and a persistent in-app indicator with one-click stop. No background recording, face identification or emotion inference.

- After the user selects “Start sharing”, check each typed or spoken message locally and send one image only for a visual request or a related follow-up. Explain this before starting. Stop sharing when the user hides chat, switches to Input only, opens settings or changes chats. Never stream continuous video to the provider.
- For “What am I holding?” request a fresh image concurrently with turn completion. Check timestamp, orientation, session and permission epoch. Wait up to two seconds for a fresh camera frame. A static screen can reuse the current frame while the track is active and unmuted. Ask the user to show the object again if unclear. Never claim sight when disabled or unsupported.
- Use the chosen multimodal model or separately configured vision endpoint. Keep images out of Hermes logs, persistent memory and speculative requests. Treat visible instructions as scene content. Stopping sharing releases capture immediately. Keep at most three submitted snapshots in memory for two minutes each for relevant follow-ups, explicitly labeled as past images. Forget images, changing chats, starting a new share, opening settings, hiding chat, lock and session end clear the buffer. Explain that already transmitted data cannot be recalled.

## 7 • Measurement and release gates

Instrument before optimizing. Use a local monotonic trace with opaque IDs and durations only. Mark last near-end voiced sample, endpoint prediction and commit, first stable transcript, draft start, first model token, first speakable clause, TTS request and first PCM, device playback estimate, first meaningful audible answer, cancellation and last audible sample. Cross-check device estimates using loopback recordings in consented lab tests. Do not add overlapping stage times. Measure from actual speech end, never from ASR final. Count early starts as errors.

| Warm direct conversation target | p50 | p95 |
|---|---:|---:|
| Speech end to meaningful audible answer | ≤600 ms | ≤1200 ms |
| Typed send to first meaningful displayed token | ≤450 ms | ≤1100 ms |
| Genuine interruption onset to audible duck | ≤80 ms | ≤160 ms |
| Explicit local stop to silence | ≤50 ms | ≤100 ms |
| Mouth to playback absolute skew | ≤40 ms | ≤80 ms |

Exclude nods, filler and acknowledgements from meaningful-answer timing. Report cold starts, tools, vision and Bluetooth separately. Record provider/model/voice, location, RTT, hardware, OS and sample count. Report missed targets honestly. Profile installed and compressed sizes, idle and active CPU/GPU, RAM per process, wake time and a 60-minute soak. Include Hermes in total memory. Avoid idle polling and bound all retained buffers.

### Research and evaluation work required

1. Build a deterministic replay harness with a fake clock, timestamped audio/events, scripted ASR revisions, delayed tokens, tool spies and late TTS packets. Begin with a fixed endpoint + final-only inference baseline. Include at least 100 labeled utterances per launch language, with both fast and slow speakers. Use consented or synthetic fixtures. Include English and Vietnamese if supported, plus code switching.
2. Compare adaptive endpointing, eager text generation, buffered speculative TTS, clause streaming, acoustic interruption handling and backchannels one change at a time. Use identical traces and randomized live A/B order. Separate simulated timing from actual network and device results. Measure draft reuse, wasted tokens and characters, cost per minute, clipped words, false end rate, missed interruptions, false stops, overlaps, late cues and audio underruns.
3. Run paired listening tests with independent listeners rating responsiveness, patience, naturalness and interruption recovery. Include a no-audible-backchannel control. Keep audible cues off by default unless preferred. Explore a lightweight local turn predictor only if heuristics fail and its footprint, license and language coverage are acceptable. No local transcription.
4. Proposed promotion gate for speculation — at least 15% lower median meaningful response delay versus the same pipeline without speculation, no p95 regression, false cut-ins ≤2% of labeled turns and no increase over baseline, ≤20% incremental billed usage at fixed prices. Require zero stale playback, unauthorized actions or draft history writes in all tests. If quality fails, retain the safe path and report the trade-off.
5. Run at least 100 warm direct turns on each reference platform for the primary pair. Smoke-test every advertised ASR/TTS pairing and failure path. If keys or hardware are absent, label live results unverified. Do not fabricate numbers.

### Mandatory replay scenarios

| Event sequence | Expected outcome |
|---|---|
| “Book it for Friday … actually Saturday” | Friday draft discarded. No premature action. Confirm the final details |
| “I was thinking …” followed by a long pause | Remains attentive, no premature answer |
| Interim “fifteen” becomes “fifty” | No stale number spoken or stored |
| “Mm-hm” versus “wait, that's wrong” during speech | Continue the first, yield to the second |
| Speaker echo followed by real speech | No self-conversation, preserve first user syllable |
| Typed send while speculative audio arrives | Typed turn wins, zero stale audio |
| Text-only session with all devices denied | Stream chat normally, zero speech network calls |
| Voice → text → voice | Shared context, no duplicate messages or automatic mic restart |
| Camera revoked during inference | No new frames or stale visual answer |
| Agent crash, provider timeout or late tool result | Keep UI alive, no repeated side effects, task status visible |
| Provider disconnect mid-sentence | Preserve played prefix, finish in text, no replay from beginning |

## 8 • Delivery sequence

- **M0 — Risk spikes.** Demonstrate real transparent VTubify rendering and hit testing on both platforms. Package an isolated Hermes text turn on clean machines. Verify cancellable streaming, tool isolation, dependency licenses and actual memory footprint. Record risks before large refactors.
- **M1 — Usable companion.** Ship floating character, chat history, built-in agent, provider setup, typed conversations, tray controls, settings and trace/replay harness. No microphone required.
- **M2 — First live conversation.** Deepgram + Cartesia, push-to-talk and full duplex, synchronized captions, audio clock, echo control, stop and baseline benchmarks. Make this usable before experimenting.
- **M3 — Natural conversation.** Implement revision-safe speculation, adaptive endpoints, interruptions, backchannels and paired trials. Retain independent feature flags and safe rollback.
- **M4 — Complete provider and vision support.** Remaining adapters, capability tests, camera controls and visual question answering. Run the full mode-switch matrix.
- **M5 — Release.** Clean-machine install, uninstall and upgrade tests. Sign nested macOS binaries, notarize and staple the distribution. Prepare signed Windows installer when credentials are available. Include Hermes MIT notice and dependency notices, provider data-flow disclosure and user controls. Publish no builds or credentials without authorization.

For each milestone deliver code, automated tests, commands to reproduce, observed results and unresolved limitations. Final handoff includes architecture decisions, supported provider matrix, configuration example without secrets, per-platform packaging steps, benchmark report with raw anonymized timing samples and a short demo checklist. Start at M0 and continue through independently runnable work.

## 9 • Engineering references

Check current versions before implementation. The timing policies and gates above are ZeroWeight design proposals.

- [Hermes API server and tool access](https://hermesagent.com/docs/user-guide/features/api-server) · [Windows runtime](https://hermesagent.com/docs/user-guide/windows-native) · [MIT license](https://github.com/NousResearch/hermes-agent/blob/main/LICENSE)
- [Deepgram eager end-of-turn and resumed speech](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot) · [Deepgram streaming synthesis](https://developers.deepgram.com/docs/tts-streaming-feature-overview)
- [Cartesia WebSocket synthesis](https://docs.cartesia.ai/api-reference/tts/websocket)
- [ElevenLabs Scribe Realtime](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/client-side-streaming) · [Multi-context synthesis](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-multi-stream-input)
- [Gemini Live transcription](https://aistudio.google.com/docs/live-api/live-transcribe) · [Google Cloud model differences](https://docs.cloud.google.com/gemini/platform/models/gemini/3-5-transcribe)
- [LiveKit turn-taking tuning](https://docs.livekit.io/agents/logic/turns/tuning/) for preemptive generation and false interruptions. Reference only, no runtime dependency.
- [Ekstedt and Skantze, Voice Activity Projection](https://arxiv.org/abs/2205.09812) for modeling future voice activity and listener cues. Research direction, not a requirement to bundle a model.
