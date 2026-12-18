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
    productName: "ZeroWeight",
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
await packager({
  icon,
  dir: stage,
  out: "release",
  overwrite: true,
  name: "ZeroWeight",
  appBundleId: "app.zeroweight.desktop",
  electronZipDir: process.env.ELECTRON_ZIP_DIR,
  asar: false,
  prune: false,
  derefSymlinks: false,
  electronVersion: pkg.devDependencies.electron,
  extendInfo: {
    NSCameraUsageDescription:
      "Send one requested photo to the selected chat provider for your visual question.",
    NSMicrophoneUsageDescription:
      "Stream speech to your chosen transcription provider while Talk is active.",
  },
});
