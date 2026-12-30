# Verification • 13 December 2026

Local macOS 15.1 arm64 development machine. No external service keys, microphone, camera or personal Hermes profile were needed for verification. No live timing claim follows from the simulated trials.

| Stage | Observed checks | Release gaps |
| --- | --- | --- |
| M0 | Private worker built a tool-free request. Packaged smoke loaded real OACs and WebGL2. Yumi had 180,062 pixels over alpha threshold and Mizune 189,314 out of 260,820 in the final sample. Synthetic center and corner mouse moves returned hit and miss for each. | Real cross-app click forwarding, focus, clean machine startup and Windows remain unverified. |
| M1 | Offline packaged smoke streamed a scripted answer through the real panel and exercised IME and mode switching. Worker tests cover forced process exit, restart, canceled generation, fake SSE and an empty profile. | Live model, native credential writes, long histories, shortcut conflicts, monitor changes and accessibility need hands-on checks. The app uses one thread per character. |
| M2 | Fake transports covered both commit configurations, playback offsets, cancellation, stale packets and provider errors. | No live full-duplex run. No hardware loopback verification, exact heard-prefix tracking, device migration or jitter tuning. Captions depend on alignment data. |
| M3 | Fake clock and synthetic fixtures covered endpoint candidates. Tests include corrections, listening cues, takeover and a separate speculative buffer with exact promotion checks. | Speculation remains disabled. No paired listener studies, real echo recordings, prosody evaluation, cost counters, summary retrieval or live promotion evidence. No verified action planner or task execution. |
| M4 | Six speech adapters have fixture coverage. Revocation is tested at the generation boundary. Camera code requires a fresh video frame and an explicit attachment. | Live voice pairings, camera revocation during OS prompts, physical orientation and vision model results remain unverified. No automatic image attachment from natural language. |
| M5 | Local unpacked macOS package booted with bundled Python. The Electron, Chromium, VTubify, fflate, native keyring and Hermes notices are included in the output tree. | No clean install, upgrade or uninstall test, full dependency and model rights review, distribution signature, notarization or Windows installer. Do not redistribute test assets. |

## Connections and visual refresh

The updated macOS bundle passed the isolated smoke check with both avatars, IME, a disconnected first message, cancel and draft recovery, all three provider tabs, subscription selection and Save & send with simulated credentials. The native icon uses the MobileApp ZeroWeight logo with a rounded mask. The packaged ICNS PNG sizes from 32 to 1024 px have transparent corners. The panel uses the VTubify platform fonts and palette. Legacy UUIDs are migrated to the urn:uuid: host format before authorization. Browser tests bind to loopback and simulate callbacks, PKCE exchange, a signed test identity, model filtering, nonce failure, plan denial, account routing and buffered OpenRouter audio. The packaged visibility check covers a visible typed turn, a hidden silent turn and a visible voice turn switching back to Text. The preview test covers an unsaved Cartesia key, voice selection, stop, provider errors, silent audio and simulated playback. No real account was connected during these automated checks. Live provider consent, credential refresh, OS storage prompts, billing and audio remain unverified.

## ONNX animation check

The packaged macOS arm64 smoke test sent muted synthetic PCM through the normal playback scheduler and observed five distinct head yaw values after drawing Mizune. The audio encoder and motion generator each reported only CPUExecutionProvider. The independent `node --test tests/motion.integration.mjs` check ran three seconds of the video project's 44.1 kHz tts2.wav through the worker. It returned 75 finalized frames with varying mouth, brow, gaze, head and body controls. Timeline tests cover lookahead replacement, an underrun gap, late frames, cancellation and partial final buffers. These checks do not measure perceived lip sync on live TTS.

The updated release directory occupies approximately 648 MiB. Motion worker RSS was 435200 KiB (425 MiB) during the packaged smoke sample. Initial model loading runs asynchronously. Until ready, playback can start with level-based lip sync. Windows CPU inference and signed packaging remain unverified.

## Results and replay

- `npm test` passed 41 tests. `npm run smoke` and the packaged executable with `--smoke` passed on this machine. Tests use local IPC, controlled inputs and fake providers. No live network or acoustic benchmark was run.
- `npm run replay` regenerates [raw synthetic samples](replay.csv). It crosses ten opening phrases with ten endings for 100 unique English scripts, 50 fast and 50 slow. It uses rectangular PCM activity markers and scripted transcript revisions. These are synthetic event traces, not intelligible recordings. No Vietnamese speech support is advertised.
- Each script runs twice. The fixed policy assumes 400 ms before inference. The adaptive scenario assumes a strong end 100 ms after speech ends. Both add fixed simulated delays of 230 ms to the token, 190 ms to PCM and 50 ms to playback. The resulting p50 and p95 were both 870 ms fixed and both 570 ms adaptive. The 300 ms difference follows directly from these inputs. Candidate counts during the internal pause were 50 and 0. The unfinished-word list was tuned on these fixtures. Counts indicate potential early candidates only, never actual audible cut-ins. This is a regression check, not an independent quality test.
- Live release targets are unmeasured. The local trace is a bounded in-memory list of stage markers and opaque IDs. It does not yet implement every protocol field, stage, cost and error metric in the specification. Before any promotion, collect 100 warm turns per reference platform with provider, location, RTT, hardware and voice held constant. Compare one change per trial, randomize order, validate actual audible timing by consented loopback and report cold starts separately. Measure denied-device fallback, overlap, waste, interruptions, underruns, skew and stale output.

## Hands-free and avatar-only mode

- A simulated clock and socket verified closure 30 seconds after local speech, draft preservation, rejection of stale events, and a fresh connection. The test compared every sample across a 300 ms lead-in, eight seconds queued before socket readiness and the next live packet.
- The microphone worklet processed recorded speech with simulated 80 ms and 96 ms echo paths. The test required at least 20 dB attenuation during the measured echo-only interval, no wake during echo alone, and a wake during overlapping speech.
- Both Electron runs loaded the WebRTC worklet with silent synthetic input. A scripted voice turn ran with the panel hidden and the avatar visible, including CPU motion inference. Physical speakers, microphone, Bluetooth routing and live provider reconnects remain untested.

## Footprint

Original preview smoke snapshot before the settings refresh in KiB, taken after switching models. Electron working sets may share memory. Python RSS was sampled separately with ps. This snapshot cannot establish steady-state resource use.

| Process | KiB |
| --- | ---: |
| Browser | 145536 |
| GPU | 119728 |
| Utility | 38000 |
| Renderer 1 | 203264 |
| Renderer 2 | 107680 |
| Python | 101648 |

The output directory used 361592 KiB according to du. A local ditto ZIP used 180936 KiB. No 60-minute soak, CPU/GPU utilization, wake-time or thermal measurements were taken.

## 16 December 2026 · Window layouts and speech

All 44 automated tests passed. Simulated Gemini 3.8 Flash TTS responses covered split streaming events, ordered PCM across requests, cancellation and missing audio. The packaged macOS arm64 smoke test matched the 1728 × 994 work area without native fullscreen, switched to 444 × 688 chat and a 356 × 92 input window beneath the avatar, and returned to full size. It checked hidden chat during hands-free speech, the hidden Talk composer, draft retention and fixed dots for simulated saved keys. Windows, live Gemini speech and OS credential writes were not exercised.

## 16 December 2026 · Hermes Agent

All 46 tests passed. The bundled AIAgent used a simulated provider stream to invoke write_file in a temporary directory, send the result back and stream the final answer. The test also checks the ChatGPT Responses and OpenRouter chat completions routes with simulated credentials and network access blocked in the Python fixture. The packaged macOS runtime passed the file tool probe. The packaged Electron smoke test checked the default switch, changing it off and on, the approval dialog and the existing chat replay. It bypasses live agent inference. No successful live provider session, physical voice task, Windows tool execution, or long-running delegation was verified.

## 16 December 2026 · Disk-backed speech playback

All 49 tests passed. The simulated Web Audio clock drained 90 seconds of 24 kHz PCM from 900 packets through the real temporary file. Every sample matched in order. Up to two seconds were scheduled ahead, plus the initial 50 ms start lead. The file handle closed after completion, replacement, Stop, provider failure and reset. A simulated storage error canceled the transport. A split MP3 fixture decoded to 4,608 samples at 44.1 kHz. Packaged macOS playback scheduled all 72,000 muted samples across three seconds with chat hidden, rendered five distinct ONNX poses and completed. Windows file cleanup and live provider playback remain unverified.

## 29 December 2026 · First-run setup, redesign and updates

All 104 unit tests and 12 integration tests passed. Development and packaged macOS arm64 smoke runs passed. They walk a new profile through every setup step with a failed sign-in, an empty key and a rejected key, then finish the tour, reopen setup from Talk with a missing connection, and check menu placement, both themes and a dismissed update notice. Invalid keys were sent to all seven key-check endpoints to confirm how each one rejects them. Valid keys, live ChatGPT and Claude sign-in, and microphone permission prompts were not exercised.

Update tests use simulated feeds and a simulated installer. The signing options were run ad hoc on a copy of the app, which verified and passed smoke with hardened runtime. No Developer ID was available, so notarization and a real download, install and restart remain unverified. Windows was not tested.
