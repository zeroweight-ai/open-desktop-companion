<h1><img src="docs/images/banner.webp" width="100%" alt="Open Desktop Companion by ZeroWeight AI, with Mizune, a catgirl with long pastel blue hair"></h1>

<p align="center">
  <a href="#download"><img src="docs/images/mac.webp" alt="Mac" height="30"></a>
  <a href="#download"><img src="docs/images/windows.webp" alt="Windows, 64-bit" height="30"></a>
  <a href="#start-contributing"><img src="docs/images/node.webp" alt="Node 22.12 or newer" height="30"></a>
  <a href="LICENSE"><img src="docs/images/license.webp" alt="MIT license" height="30"></a>
</p>

ZeroWeight AI puts an animated anime character on your desktop. Type to her or talk out loud. She answers with her own voice, moves her lips and body as she speaks, and gets to know you over time.

<p align="center"><img src="docs/images/app.webp" width="100%" alt="Mizune stands on a laptop desktop beside a chat window where she is talking with the user"></p>

- **Talk hands-free.** Tap the microphone once and have a conversation. You can interrupt her.
- **Keep her beside your work.** Hide the chat and she stays on screen, with or without a small message bar.
- **Build a relationship.** Each character has her own memories of you and her own hearts to earn.
- **Get things done.** If you allow it, Hermes Agent can work with files and run commands on your computer.
- **Bring your own.** Add an `.oac` avatar, write a personality and choose a voice.

## Meet the characters

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/images/mizune.webp" width="180" alt="Mizune"><br><b>Mizune</b><br>A sleepy, soft-spoken catgirl who loves rain</td>
    <td align="center" width="25%"><img src="docs/images/kinako.webp" width="180" alt="Kinako"><br><b>Kinako</b><br>A bright, chatty music nerd with a radio host’s energy</td>
    <td align="center" width="25%"><img src="docs/images/yumi.webp" width="180" alt="Yumi"><br><b>Yumi</b><br>Sweet, playful and a little cheeky</td>
    <td align="center" width="25%"><img src="docs/images/yukina.webp" width="180" alt="Yukina"><br><b>Yukina</b><br>Cool and dry-humoured, with a hidden soft heart</td>
  </tr>
</table>

All four come with the app. They are made by VTubify, a ZeroWeight AI product.

## Download

- [Mac with Apple Silicon](https://github.com/zeroweight-ai/open-desktop-companion/releases/latest/download/ZeroWeight-Mac-Apple-Silicon.dmg) (M1 or later, macOS 13.4 or later)
- [Mac with Intel](https://github.com/zeroweight-ai/open-desktop-companion/releases/latest/download/ZeroWeight-Mac-Intel.dmg) (macOS 13.4 or later)
- [Windows, 64-bit](https://github.com/zeroweight-ai/open-desktop-companion/releases/latest/download/ZeroWeight-Windows.exe). The installer isn’t signed yet, so Windows may warn you. Choose **More info**, then **Run anyway**.

To check your Mac, open the Apple menu and choose **About This Mac**. The app keeps itself up to date. Older versions are on the [releases page](https://github.com/zeroweight-ai/open-desktop-companion/releases).

You connect your own AI service, such as a ChatGPT plan or an API key from OpenAI, Claude or DeepSeek. Voice is optional and uses a separate key. The [user guide](docs/guide.md) covers setup, and [data sharing and costs](docs/guide.md#data-credentials-and-costs) explains what is sent where.

## Start contributing

Use Git, Node.js 22.12 or newer and npm. The standalone suite runs with simulated providers and local browser callbacks. It needs no API keys, hardware permissions, Python installation or model files.

```sh
git clone https://github.com/zeroweight-ai/open-desktop-companion.git
cd open-desktop-companion
npm ci --ignore-scripts
npm test
```

Try changing a conversation rule in [ui/core.mjs](ui/core.mjs) and running `node --test tests/turns.test.mjs`. See [Contributing](CONTRIBUTING.md) for the fork and pull request workflow.

## Run from source

Check the [full build prerequisites](docs/guide.md#build-and-verify) before running setup. The [user guide](docs/guide.md#run-the-companion) covers connecting an AI service, hands-free voice chat, image attachments and privacy controls.

**Before connecting a provider**, review [data sharing and costs](docs/guide.md#data-credentials-and-costs). Hermes Agent can edit files and run commands with your OS permissions. Setup asks whether to allow it. Change it anytime under **Settings → General → Do tasks on this computer**.

## Find your way around

| Directory               | Contents                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [desktop](desktop/)     | Electron main process, preload bridge, credentials and provider connections                                                                                 |
| [ui](ui/)               | Chat panel, avatar renderer, audio capture and playback timing                                                                                              |
| [workers](workers/)     | Python workers for Hermes                                                                                                                                   |
| [engine](engine/)       | VTubify avatar format, runtime and WebGL renderer                                                                                                           |
| [animation](animation/) | Speech-driven motion models and the Rust program that runs them                                                                                             |
| [models](models/)       | Built-in characters                                                                                                                                         |
| [scripts](scripts/)     | Build, packaging, replay and opt-in provider checks                                                                                                         |
| [tests](tests/)         | Standalone tests and full runtime integration tests                                                                                                         |
| [docs](docs/)           | [Architecture](docs/guide.md#architecture-and-boundaries), [design goals](docs/ZeroWeight-Desktop-Spec.md) and [verification history](docs/VERIFICATION.md) |

## Community

[Open an issue](https://github.com/zeroweight-ai/open-desktop-companion/issues/new/choose) to report a problem or suggest an idea. Read the [code of conduct](CODE_OF_CONDUCT.md) and [security reporting instructions](SECURITY.md).

### Star history

[![GitHub stars by date, based on current stargazers](docs/images/stars.svg)](https://github.com/zeroweight-ai/open-desktop-companion/stargazers)

<!-- Refresh with an authenticated GitHub CLI from the repository root using node scripts/stars.mjs. Render the other artwork with npm run art. -->

## Code signing policy

The Mac app is signed by ZEROWEIGHT TECHNOLOGY COMPANY LIMITED and notarized by Apple. The Windows installer isn’t signed yet. We plan to apply to the [SignPath Foundation](https://signpath.org), which signs open source projects for free.

- **What we sign:** only installers built from this repository. Everything in it that ZeroWeight AI made is under the [MIT license](LICENSE), including the characters, the motion models and the VTubify engine.
- **Who approves:** ZeroWeight AI maintainers write and review changes, and a maintainer approves each release by hand.
- **Privacy:** the app sends messages, speech and images only to the services you connect, and checks GitHub for updates. See [data sharing and costs](docs/guide.md#data-credentials-and-costs).
- **Uninstall:** on Windows, use **Settings → Apps → Installed apps**. On a Mac, move the app to the Trash. Your chats and settings stay on the computer until you delete the ZeroWeight folder in `%APPDATA%` or `~/Library/Application Support`.

## License

The source code, built-in characters and motion models are available under the [MIT License](LICENSE). The VTubify engine in [engine](engine/) uses the [Apache License 2.0](engine/LICENSE). Bundled fonts retain their [SIL Open Font License and credits](ui/fonts/OFL-LICENSE.txt). Third-party software has separate terms.
