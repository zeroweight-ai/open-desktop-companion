# Open Desktop Companion

ZeroWeight is an AI desktop companion with animated avatars, voice chat and optional Hermes Agent tools. Type a message, hold the microphone to talk, or hide the chat window and continue hands-free. Each character keeps a separate conversation.

**Developer preview** · Tested locally on Apple Silicon. Windows x64 still needs device testing. The full app requires external avatar models, the VTubify engine and motion assets. These inputs and packaged builds are excluded from this repository.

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

Check the [full build prerequisites](docs/guide.md#build-and-verify) before running setup. The [user guide](docs/guide.md#run-the-companion) covers provider selection, microphone modes, camera attachments and privacy controls.

**Before connecting a provider**, review [data sharing and costs](docs/guide.md#data-credentials-and-costs). Hermes Agent is enabled by default and can edit files and run commands with your OS permissions. Turn it off under **Settings → General → Hermes Agent** for chat only.

## Find your way around

| Directory | Contents |
| --- | --- |
| [desktop](desktop/) | Electron main process, preload bridge, credentials and provider connections |
| [ui](ui/) | Chat panel, avatar renderer, audio capture and playback timing |
| [workers](workers/) | Python workers for Hermes and speech-driven motion |
| [scripts](scripts/) | Build, packaging, replay and opt-in provider checks |
| [tests](tests/) | Standalone tests and full runtime integration tests |
| [docs](docs/) | [Architecture](docs/guide.md#architecture-and-boundaries), [design goals](docs/ZeroWeight-Desktop-Spec.md) and [verification history](docs/VERIFICATION.md) |

## Community

Read the [code of conduct](CODE_OF_CONDUCT.md) and [security reporting instructions](SECURITY.md).

## License

The original source code is available under the [MIT License](LICENSE). Bundled fonts retain their [SIL Open Font License and credits](ui/fonts/OFL-LICENSE.txt). External models and third-party software have separate terms.
