// Fetch the Windows x64 runtime so the installer can be built on a Mac.
// The app code in dist is shared. Only Python and native modules differ.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
const run = promisify(execFile);
const out = path.resolve(".build/win32-x64");
fs.mkdirSync(out, { recursive: true });

async function download(url, algorithm, expected) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`${response.status} for ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = createHash(algorithm).update(data).digest("base64");
  if (actual !== expected) throw Error("Checksum mismatch for " + url);
  return data;
}
// Each part is unpacked beside its final name, so a stopped run leaves no
// half-filled folder that looks finished.
async function part(name, stamp, fill) {
  const folder = path.join(out, name);
  const mark = path.join(out, name + ".stamp");
  if (
    fs.existsSync(folder) &&
    fs.existsSync(mark) &&
    fs.readFileSync(mark, "utf8") === stamp
  )
    return;
  const partial = folder + ".partial";
  fs.rmSync(partial, { recursive: true, force: true });
  fs.mkdirSync(partial);
  await fill(partial);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.renameSync(partial, folder);
  fs.writeFileSync(mark, stamp);
}
async function archive(folder, name, data) {
  const file = path.join(out, name);
  fs.writeFileSync(file, data);
  await run("tar", ["-xzf", file, "-C", folder, "--strip-components=1"]);
  fs.rmSync(file);
}
const wheels = (folder, args) =>
  run("uv", [
    "pip",
    "install",
    "--target",
    folder,
    "--python-platform",
    "x86_64-pc-windows-msvc",
    "--python-version",
    "3.14",
    "--only-binary",
    ":all:",
    ...args,
  ]);

const release = "20251120";
const python = `https://github.com/astral-sh/python-build-standalone/releases/download/${release}/cpython-3.14.0%2B${release}-x86_64-pc-windows-msvc-install_only_stripped.tar.gz`;
const pythonHash =
  "42a45020cff6a33e0d4f38f63d68c81240f0efa765e1e5a23693fb4c4a9f5e9a";
const keyring = JSON.parse(fs.readFileSync("package-lock.json")).packages[
  "node_modules/@napi-rs/keyring-win32-x64-msvc"
];
const agentLock = ".build/agent-lock.txt";
const motionLock = "workers/motion-requirements.txt";
const deps = ["ruamel.yaml==0.18.16", "certifi==2026.10.19"];

await Promise.all([
  part("python", pythonHash, async (folder) =>
    archive(
      folder,
      "python.tar.gz",
      await download(
        python,
        "sha256",
        Buffer.from(pythonHash, "hex").toString("base64"),
      ),
    ),
  ),
  part("keyring", keyring.integrity, async (folder) =>
    archive(
      folder,
      "keyring.tgz",
      await download(
        keyring.resolved,
        "sha512",
        keyring.integrity.replace("sha512-", ""),
      ),
    ),
  ),
  part("agent-deps", fs.readFileSync(agentLock, "utf8"), (folder) =>
    wheels(folder, ["--no-deps", "-r", agentLock]),
  ),
  part("motion-deps", fs.readFileSync(motionLock, "utf8"), (folder) =>
    wheels(folder, ["-r", motionLock]),
  ),
  part("deps", deps.join("\n"), (folder) => wheels(folder, deps)),
]);
console.log("Windows runtime ready in " + out);
