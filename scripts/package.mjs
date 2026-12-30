import { packager } from "@electron/packager";
import fs from "node:fs";
import path from "node:path";
const pkg = JSON.parse(fs.readFileSync("package.json"));
const stage = fs.mkdtempSync(".build/package-");
const binary =
  "@napi-rs/keyring-" +
  process.platform +
  "-" +
  process.arch +
  (process.platform === "win32" ? "-msvc" : "");
for (const file of [
  "dist",
  "desktop",
  "LICENSE",
  "node_modules/jose",
  "node_modules/mpg123-decoder",
  "node_modules/@wasm-audio-decoders/common",
  "node_modules/@eshaz/web-worker",
  "node_modules/simple-yenc",
  "node_modules/ws",
  "node_modules/@napi-rs/keyring",
  "node_modules/" + binary,
]) {
  fs.cpSync(file, path.join(stage, file), {
    recursive: true,
    verbatimSymlinks: true,
  });
}
fs.writeFileSync(
  path.join(stage, "package.json"),
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    main: pkg.main,
    // Names the data folder and key storage. Changing it loses both.
    productName: "ZeroWeight",
    updates: {
      feed: process.env.ZW_UPDATE_FEED || pkg.updates.feed,
      page: process.env.ZW_UPDATE_PAGE || pkg.updates.page,
    },
  }),
);
import icons from "png2icons";
const png = fs.readFileSync("dist/ui/app-icon.png");
const win = process.platform === "win32";
const icon = path.resolve(".build/ZeroWeight." + (win ? "ico" : "icns"));
fs.writeFileSync(
  icon,
  win
    ? icons.createICO(png, icons.BICUBIC, 0, false, true)
    : icons.createICNS(png, icons.BICUBIC, 0),
);
// Signing is optional for local builds. Automatic installs need it on macOS.
const identity = !win && process.env.ZW_SIGN_IDENTITY;
const notary = identity && process.env.ZW_NOTARY_PROFILE;
const machO = new Set(["cffaedfe", "cafebabe", "cefaedfe"]);
function isCode(file) {
  if (fs.statSync(file).isDirectory()) return true;
  const head = Buffer.alloc(4);
  const fd = fs.openSync(file);
  fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  return machO.has(head.toString("hex"));
}
await packager({
  appVersion: pkg.version,
  ...(identity && {
    osxSign: {
      identity,
      // Models and images are sealed by the bundle, not signed one by one.
      ignore: (file) => !isCode(file),
      optionsForFile: () => ({
        entitlements: "scripts/entitlements.plist",
        hardenedRuntime: true,
      }),
    },
  }),
  ...(notary && { osxNotarize: { keychainProfile: notary } }),
  icon,
  dir: stage,
  out: "release",
  overwrite: true,
  name: "ZeroWeight AI",
  appBundleId: "app.zeroweight.desktop",
  electronZipDir: process.env.ELECTRON_ZIP_DIR,
  asar: false,
  prune: false,
  derefSymlinks: false,
  electronVersion: pkg.devDependencies.electron,
  extendInfo: {
    NSCameraUsageDescription:
      "Share a camera image with your selected chat provider for visual requests.",
    NSMicrophoneUsageDescription:
      "Stream speech to your chosen transcription provider while Talk is active.",
  },
});
// The stage is a full copy of the app, so do not let them pile up.
fs.rmSync(stage, { recursive: true, force: true });
