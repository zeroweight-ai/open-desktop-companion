// Pinned downloads for the build. Each part is unpacked beside its final name,
// so a stopped run leaves no half-filled folder that looks finished.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
export const run = promisify(execFile);

export async function part(out, name, stamp, fill) {
  const folder = path.join(out, name);
  const mark = path.join(out, name + ".stamp");
  if (
    fs.existsSync(folder) &&
    fs.existsSync(mark) &&
    fs.readFileSync(mark, "utf8") === stamp
  )
    return folder;
  const partial = folder + ".partial";
  fs.rmSync(partial, { recursive: true, force: true });
  fs.mkdirSync(partial, { recursive: true });
  await fill(partial);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.renameSync(partial, folder);
  fs.writeFileSync(mark, stamp);
  return folder;
}
// hash is "sha256-" or "sha512-" and the digest in hex or base64.
export async function unpack(folder, url, hash, strip = 1) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`${response.status} for ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  const [algorithm, expected] = hash.split(/-(.*)/);
  const digest = createHash(algorithm).update(data).digest();
  if (![digest.toString("hex"), digest.toString("base64")].includes(expected))
    throw Error("Checksum mismatch for " + url);
  const file = folder + path.extname(new URL(url).pathname);
  fs.writeFileSync(file, data);
  // Windows and macOS both have bsdtar, which also reads zip files.
  await run("tar", ["-xf", file, "-C", folder, "--strip-components=" + strip]);
  fs.rmSync(file);
}

// Hermes's resolved core set, including its dependency overrides. Exported for
// every build, because an old list once left a library out.
export async function agentLock() {
  const file = ".build/agent-lock.txt";
  await run("uvx", [
    "--from",
    "uv@0.13.16",
    "uv",
    "export",
    "--project",
    ".build/hermes",
    "--frozen",
    "--no-dev",
    "--no-default-groups",
    "--no-emit-project",
    "--extra",
    "anthropic",
    "--quiet",
    "--output-file",
    file,
  ]);
  return fs.readFileSync(file, "utf8");
}
