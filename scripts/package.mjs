import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { minimumMacOS } from "./motion.mjs";
const pkg = JSON.parse(fs.readFileSync("package.json"));
const stage = fs.mkdtempSync(".build/package-");
// Pass win32-x64 or darwin-x64 to package for another system on a Mac, after
// scripts/runtime.mjs.
const host = process.platform + "-" + process.arch;
const target = process.argv[2] || host;
const [platform, arch] = target.split("-");
const win = platform === "win32";
const cross = target !== host;
const foreign = path.resolve(".build", target);
if (cross && !fs.existsSync(path.join(foreign, "python")))
  throw Error("Run node scripts/runtime.mjs " + target + " first");
const native = ["python", "deps", "agent-deps", "motion"];
const replaced = cross ? native.map((name) => path.join("dist", name)) : [];
// Only Windows keeps keys in the system store. See desktop/connections.cjs.
const binary = "@napi-rs/keyring-" + target + "-msvc";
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
  ...(win ? ["node_modules/@napi-rs/keyring"] : []),
  ...(win && !cross ? ["node_modules/" + binary] : []),
]) {
  fs.cpSync(file, path.join(stage, file), {
    recursive: true,
    verbatimSymlinks: true,
    filter: (from) =>
      !replaced.includes(from) && path.basename(from) !== ".DS_Store",
  });
}
if (cross) {
  for (const name of native)
    fs.cpSync(path.join(foreign, name), path.join(stage, "dist", name), {
      recursive: true,
      // Otherwise links inside Python would point to this computer.
      verbatimSymlinks: true,
    });
  if (win)
    fs.cpSync(
      path.join(foreign, "keyring"),
      path.join(stage, "node_modules", binary),
      { recursive: true },
    );
}
// Python never saves compiled code in the app, so without this it compiles
// thousands of files at every launch. The compiled form is the same on every
// system. It is not checked against file dates, which installers change.
function precompile(root) {
  const python = fs
    .readdirSync(".build/python")
    .find((name) => name.startsWith("cpython-3.14.0-"));
  execFileSync(
    path.join(
      ".build/python",
      python,
      process.platform === "win32" ? "python.exe" : "bin/python3",
    ),
    [
      "-I",
      "-m",
      "compileall",
      "-q",
      "-j",
      "0",
      "--invalidation-mode",
      "unchecked-hash",
      "-x",
      "[/\\\\](tests?|testing|idlelib|lib2to3)[/\\\\]",
      // Keep this computer's folders out of the compiled files.
      "-s",
      root,
      ...["python", "hermes", "agent-deps", "deps"].map((name) =>
        path.join(root, name),
      ),
    ],
    { stdio: "inherit" },
  );
}
precompile(path.join(stage, "dist"));
const feed = process.env.ZW_UPDATE_FEED || pkg.updates.feed;
fs.writeFileSync(
  path.join(stage, "package.json"),
  JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    main: pkg.main,
    // Names the data folder and key storage. Changing it loses both.
    productName: "ZeroWeight",
    updates: {
      feed,
      page: process.env.ZW_UPDATE_PAGE || pkg.updates.page,
    },
  }),
);
import icons from "png2icons";
const png = fs.readFileSync("dist/ui/app-icon.png");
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
const [folder] = await packager({
  platform,
  arch,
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
  win32metadata: {
    CompanyName: "ZeroWeight",
    FileDescription: "ZeroWeight AI",
    ProductName: "ZeroWeight AI",
  },
  extendInfo: {
    // The oldest that onnxruntime runs on.
    LSMinimumSystemVersion: minimumMacOS,
    NSCameraUsageDescription:
      "Share a camera image with your selected chat provider for visual requests.",
    NSMicrophoneUsageDescription:
      "Stream speech to your chosen transcription provider while Talk is active.",
  },
});
// The Windows updater reads its download folder name from this file.
if (win)
  fs.writeFileSync(
    path.join(folder, "resources/app-update.yml"),
    `provider: generic\nurl: ${JSON.stringify(feed)}\nupdaterCacheDirName: zeroweight-updater\n`,
  );
// The stage is a full copy of the app, so do not let them pile up.
// Finder can add a file to a folder while it is being deleted, so try again.
fs.rmSync(stage, {
  recursive: true,
  force: true,
  maxRetries: 10,
  retryDelay: 200,
});
