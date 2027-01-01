// Turn a packaged app into what people download and what the updater reads.
// macOS: DMG to install, ZIP and JSON feed to update.
// Windows: one installer for both, with its hash in latest.yml, and a JSON feed.
// Nothing is uploaded here.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pkg = JSON.parse(fs.readFileSync("package.json"));
const { version } = pkg;
const target = process.argv[2] || process.platform + "-" + process.arch;
const mac = target.startsWith("darwin-");
const arch = target.split("-")[1];
const folder = path.resolve("release/ZeroWeight AI-" + target);
const app = path.join(folder, "ZeroWeight AI.app");
const out = path.resolve("release/updates");
const base = process.env.ZW_DOWNLOAD_BASE || pkg.updates.feed;
const identity = process.env.ZW_SIGN_IDENTITY;
const notary = process.env.ZW_NOTARY_PROFILE;
const quiet = { stdio: ["ignore", "ignore", "inherit"] };

const built = JSON.parse(
  fs.readFileSync(
    path.join(
      folder,
      mac ? "ZeroWeight AI.app/Contents/Resources" : "resources",
      "app/package.json",
    ),
  ),
);
if (built.version !== version)
  throw Error("Package " + version + " first. Found " + built.version);

// Keep the other platform's files, but only while they match this version.
fs.mkdirSync(out, { recursive: true });
const feedName = (name) => "update-" + name + ".json";
const targets = ["darwin-arm64", "darwin-x64", "win32-x64"];
const releaseOf = (name) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(out, feedName(name))))
      .currentRelease;
  } catch {}
};
const other = targets.filter((name) => name !== target);
const keep = other.some((name) => releaseOf(name) === version);
// Websites link to these names, which stay the same in every release.
const fixed = {
  "darwin-arm64": "ZeroWeight-Mac-Apple-Silicon.dmg",
  "darwin-x64": "ZeroWeight-Mac-Intel.dmg",
  "win32-x64": "ZeroWeight-Windows.exe",
}[target];
const belongs = (file) =>
  file === fixed ||
  (mac
    ? (/\.(dmg|zip)$/.test(file) && file.includes("-" + arch + ".")) ||
      file === feedName(target)
    : /\.(exe|blockmap)$/.test(file) ||
      file === "latest.yml" ||
      file === feedName(target));
for (const file of fs.readdirSync(out))
  if (!keep || belongs(file)) fs.rmSync(path.join(out, file));

let update;
if (mac) {
  let ready = false;
  try {
    execFileSync("codesign", ["--verify", "--deep", "--strict", app], {
      stdio: "ignore",
    });
    execFileSync("xcrun", ["stapler", "validate", app], { stdio: "ignore" });
    ready = true;
  } catch {}
  update = `ZeroWeight-${version}-${target}.zip`;
  // ditto keeps the links and signatures inside a macOS bundle.
  execFileSync("ditto", [
    "-c",
    "-k",
    "--sequesterRsrc",
    "--keepParent",
    app,
    path.join(out, update),
  ]);
  // Dragging out of a DMG matters: macOS runs an app opened from Downloads from
  // a read-only copy, which cannot update itself.
  const dmg = path.join(out, `ZeroWeight-${version}-${arch}.dmg`);
  const disk = fs.mkdtempSync(path.resolve(".build/dmg-"));
  try {
    execFileSync("cp", ["-Rc", app, disk]);
    fs.symlinkSync("/Applications", path.join(disk, "Applications"));
    execFileSync(
      "hdiutil",
      [
        "create",
        "-volname",
        "ZeroWeight AI",
        "-srcfolder",
        disk,
        "-format",
        "ULFO",
        "-ov",
        dmg,
      ],
      quiet,
    );
  } finally {
    fs.rmSync(disk, { recursive: true, force: true });
  }
  if (identity)
    execFileSync("codesign", ["--sign", identity, "--timestamp", dmg], quiet);
  if (identity && notary) {
    execFileSync(
      "xcrun",
      ["notarytool", "submit", dmg, "--keychain-profile", notary, "--wait"],
      { stdio: "inherit" },
    );
    execFileSync("xcrun", ["stapler", "staple", dmg], quiet);
  }
  if (!ready)
    console.warn(
      "\nDO NOT PUBLISH: this build is not signed and notarized. macOS blocks it on other computers and it cannot update itself.\n",
    );
} else {
  const { build, Platform, Arch } = await import("electron-builder");
  update = `ZeroWeight-Setup-${version}-${arch}.exe`;
  const work = path.resolve(".build/installer");
  fs.rmSync(work, { recursive: true, force: true });
  await build({
    targets: Platform.WINDOWS.createTarget("nsis", Arch[arch]),
    prepackaged: folder,
    publish: "never",
    config: {
      appId: "app.zeroweight.desktop",
      productName: "ZeroWeight AI",
      directories: { output: work },
      win: {
        icon: ".build/ZeroWeight.ico",
      },
      nsis: {
        artifactName: update,
        // Per user, so neither installing nor updating needs an administrator.
        oneClick: true,
        perMachine: false,
        deleteAppDataOnUninstall: false,
      },
      publish: { provider: "generic", url: base },
    },
  });
  for (const file of [update, update + ".blockmap", "latest.yml"])
    fs.renameSync(path.join(work, file), path.join(out, file));
  fs.rmSync(work, { recursive: true, force: true });
}

// Copied last, so it includes the notarization ticket.
fs.copyFileSync(
  path.join(out, mac ? `ZeroWeight-${version}-${arch}.dmg` : update),
  path.join(out, fixed),
  fs.constants.COPYFILE_FICLONE,
);
fs.writeFileSync(
  path.join(out, feedName(target)),
  JSON.stringify(
    {
      currentRelease: version,
      releases: [
        {
          version,
          updateTo: {
            version,
            name: "ZeroWeight AI " + version,
            pub_date: new Date().toISOString(),
            url: base + "/" + update,
          },
        },
      ],
    },
    null,
    2,
  ) + "\n",
);
console.log("Built in " + out + ":\n  " + fs.readdirSync(out).join("\n  "));
// Every app reads the latest release, so one without its files stops updates.
const missing = targets.filter((name) => releaseOf(name) !== version);
const unready = ["arm64", "x64"].filter((name) => {
  const disk = path.join(out, `ZeroWeight-${version}-${name}.dmg`);
  try {
    execFileSync("xcrun", ["stapler", "validate", disk], { stdio: "ignore" });
  } catch {
    return true;
  }
});
if (missing.length)
  console.log("\nStill needed for this release: " + missing.join(", "));
else if (unready.length)
  console.log(
    "\nNot ready to upload: no notarized macOS DMG for " + unready.join(", "),
  );
else
  console.log(
    `\nUpload everything together:\n  gh release create v${version} release/updates/*`,
  );
