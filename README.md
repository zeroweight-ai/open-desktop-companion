<h1><img src="docs/images/banner.png" width="100%" alt="ZeroWeight — Open Desktop Companion"></h1>

<p align="center">
  <a href="docs/VERIFICATION.md"><img src="docs/images/preview.svg" alt="Developer preview" height="28"></a>
  <a href="package.json"><img src="docs/images/node.svg" alt="Node 22.12+" height="28"></a>
  <a href="https://github.com/zeroweight-ai/open-desktop-companion/actions/workflows/ci.yml"><img src="docs/images/tests.svg" alt="CI tests" height="28"></a>
  <a href="LICENSE"><img src="docs/images/license.svg" alt="MIT license" height="28"></a>
</p>

<p align="center">
  <a href="docs/guide.md">User guide</a> ·
  <a href="#start-contributing">Quick start</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://github.com/zeroweight-ai/open-desktop-companion/issues/new/choose">Open an issue</a>
</p>

ZeroWeight AI is a desktop companion with animated avatars, voice chat and optional Hermes Agent tools. Type a message, tap the microphone to talk, or hide the chat window and continue hands-free. Use the sidebar to find or start chats and choose a character for each conversation.

**Platform support** · Tested locally on Apple Silicon. Windows x64 still needs device testing. The characters, VTubify engine and motion models are included. Packaged builds are on the [releases page](https://github.com/zeroweight-ai/open-desktop-companion/releases).

## Start contributing

Use Git, Node.js 22.12 or newer and npm. The standalone suite runs with simulated providers and local browser callbacks. It needs no API keys, hardware permissions, Python installation or model files.

```sh
git clone https://github.com/zeroweight-ai/open-desktop-companion.git
cd open-desktop-companion
npm ci --ignore-scripts
npm test
```

Try changing a conversation rule in [ui/core.mjs](ui/core.mjs) and running `node --test tests/turns.test.mjs`. See [Contributing](CONTRIBUTING.md) for the fork and pull request workflow.

## Run the app

Check the [full build prerequisites](docs/guide.md#build-and-verify) before running setup. The [user guide](docs/guide.md#run-the-companion) covers connecting an AI service, hands-free voice chat, image attachments and privacy controls.

**Before connecting a provider**, review [data sharing and costs](docs/guide.md#data-credentials-and-costs). Hermes Agent can edit files and run commands with your OS permissions. Setup asks whether to allow it. Change it anytime under **Settings → General → Do tasks on this computer**.

## Find your way around

| Directory               | Contents                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [desktop](desktop/)     | Electron main process, preload bridge, credentials and provider connections                                                                                 |
| [ui](ui/)               | Chat panel, avatar renderer, audio capture and playback timing                                                                                              |
| [workers](workers/)     | Python workers for Hermes and speech-driven motion                                                                                                          |
| [engine](engine/)       | VTubify avatar format, runtime and WebGL renderer                                                                                                           |
| [animation](animation/) | Speech-driven motion runtime and models                                                                                                                     |
| [models](models/)       | Built-in characters                                                                                                                                         |
| [scripts](scripts/)     | Build, packaging, replay and opt-in provider checks                                                                                                         |
| [tests](tests/)         | Standalone tests and full runtime integration tests                                                                                                         |
| [docs](docs/)           | [Architecture](docs/guide.md#architecture-and-boundaries), [design goals](docs/ZeroWeight-Desktop-Spec.md) and [verification history](docs/VERIFICATION.md) |

## Community

Read the [code of conduct](CODE_OF_CONDUCT.md) and [security reporting instructions](SECURITY.md).

### Star history

[![GitHub stars by date, based on current stargazers](docs/images/stars.svg)](https://github.com/zeroweight-ai/open-desktop-companion/stargazers)

<!-- Refresh with an authenticated GitHub CLI from the repository root using node scripts/stars.mjs. -->

## License

The source code, built-in characters and motion models are available under the [MIT License](LICENSE). The VTubify engine in [engine](engine/) uses the [Apache License 2.0](engine/LICENSE). Bundled fonts retain their [SIL Open Font License and credits](ui/fonts/OFL-LICENSE.txt). Third-party software has separate terms.
