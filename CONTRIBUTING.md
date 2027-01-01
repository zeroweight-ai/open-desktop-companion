# Contributing to Open Desktop Companion

Small fixes, accessibility improvements, test cases and documentation are welcome. Check [existing issues](https://github.com/zeroweight-ai/open-desktop-companion/issues) first. For a new provider or a change to permissions, discuss the use case and data flow before a large implementation.

## Make a pull request

1. Fork the repository on GitHub. Replace YOUR-USERNAME below with your GitHub handle.

   ```sh
   git clone https://github.com/YOUR-USERNAME/open-desktop-companion.git
   cd open-desktop-companion
   git remote add upstream https://github.com/zeroweight-ai/open-desktop-companion.git
   git fetch upstream
   git switch -c fix/cancel-playback upstream/main
   npm ci --ignore-scripts
   npm test
   ```

2. Keep the change focused. Follow the surrounding style, use two spaces in JavaScript and four in Python. Add a regression test for a bug and update the guide when behavior changes. Use synthetic inputs and mock network responses.
3. Run the relevant checks below. Review the staged patch before committing. For example, for a playback fix run

   ```sh
   npm test
   git add desktop/playback.cjs tests/playback.test.mjs
   git diff --cached --check
   git diff --cached
   git commit -m "Stop queued playback when a turn is cancelled"
   git push -u origin HEAD
   ```

4. Open a pull request from your fork into `zeroweight-ai/open-desktop-companion:main`. Describe what changed, link related issues and list tests run and any gaps. Include redacted screenshots for visual changes. Use a draft for early feedback.
5. Check CI and respond to review comments. Push follow-up commits to the same branch to update the PR.

## Choose checks

| Change                                            | Check from the repository root                                                                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Any source change                                 | `npm test` on Node 22.12+ with local loopback available                                                                       |
| Conversation timing                               | `npm run replay` and inspect changes to `docs/replay.csv`                                                                     |
| Python, motion, audio worklet or provider routing | After [full setup](docs/guide.md#build-and-verify), run `npm run build`, `npm run test:motion` and `npm run test:integration` |
| Window, avatar or packaging                       | With full inputs, run `npm run smoke` and report your OS and architecture                                                     |

If you cannot run the full build, list the untested paths in your PR. CI runs the standalone suite. Paid provider checks are optional. Keep credentials, personal transcripts, recordings, personal avatars and generated packages out of commits and issue attachments. Include attribution and redistribution terms for new third-party files.

## Licensing

Submit original code under the project’s [MIT License](LICENSE). Identify any third-party material and include its license in the PR.
