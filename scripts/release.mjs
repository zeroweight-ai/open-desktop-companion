// Turn the packaged app into the two files the updater reads: a ZIP and a small
// JSON feed. Nothing is uploaded here.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pkg = JSON.parse(fs.readFileSync("package.json"));
const { platform, arch } = process;
const mac = platform === "darwin";
const target = platform + "-" + arch;
const folder = path.resolve("release/ZeroWeight AI-" + target);
const app = path.join(folder, "ZeroWeight AI.app");
const out = path.resolve("release/updates");
const name = `ZeroWeight-${pkg.version}-${target}.zip`;
const zip = path.join(out, name);
const base = process.env.ZW_DOWNLOAD_BASE || pkg.updates.feed;

const built = JSON.parse(
  fs.readFileSync(
    path.join(
      folder,
      mac ? "ZeroWeight AI.app/Contents/Resources" : "resources",
      "app/package.json",
    ),
  ),
);
if (built.version !== pkg.version)
  throw Error("Package " + pkg.version + " first. Found " + built.version);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// ditto keeps the links and signatures inside a macOS bundle.
if (mac)
  execFileSync("ditto", [
    "-c",
    "-k",
    "--sequesterRsrc",
    "--keepParent",
    app,
    zip,
  ]);
else
  execFileSync("tar", [
    "-a",
    "-c",
    "-f",
    zip,
    "-C",
    path.dirname(folder),
    path.basename(folder),
  ]);
const feed = path.join(out, "update-" + target + ".json");
fs.writeFileSync(
  feed,
  JSON.stringify(
    {
      currentRelease: pkg.version,
      releases: [
        {
          version: pkg.version,
          updateTo: {
            version: pkg.version,
            name: "ZeroWeight AI " + pkg.version,
            pub_date: new Date().toISOString(),
            url: base + "/" + name,
          },
        },
      ],
    },
    null,
    2,
  ) + "\n",
);
if (mac) {
  try {
    execFileSync("codesign", ["--verify", "--deep", "--strict", app], {
      stdio: "ignore",
    });
    execFileSync("xcrun", ["stapler", "validate", app], { stdio: "ignore" });
  } catch {
    console.warn(
      "This build is not signed and notarized. People will get a download link instead of an automatic install.",
    );
  }
}
console.log("Ready to upload:\n  " + zip + "\n  " + feed);
console.log(`\ngh release create v${pkg.version} release/updates/*`);
