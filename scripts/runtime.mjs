// Fetch the runtime for another system, so its app can be built on this Mac:
//   node scripts/runtime.mjs win32-x64     or     darwin-x64
// The app code in dist is shared. Only Python and native modules differ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { motion } from "./motion.mjs";
import { agentLock, part, run, unpack } from "./parts.mjs";

const release = "20251120";
const systems = {
  "win32-x64": {
    platform: "x86_64-pc-windows-msvc",
    python: "42a45020cff6a33e0d4f38f63d68c81240f0efa765e1e5a23693fb4c4a9f5e9a",
    keyring: "win32-x64-msvc",
  },
  "darwin-x64": {
    platform: "x86_64-apple-darwin",
    python: "eb0a5915f58c3dcb64d587e951f8942e6c9c6af63fab8bbb5596d1ce5738c2a4",
  },
};
const target = process.argv[2];
const system = systems[target];
if (!system) throw Error("Choose one of " + Object.keys(systems).join(", "));
const out = path.resolve(".build", target);
fs.mkdirSync(out, { recursive: true });

const wheels = (folder, args) =>
  run("uv", [
    "pip",
    "install",
    "--target",
    folder,
    "--python-platform",
    system.platform,
    "--python-version",
    "3.14",
    "--only-binary",
    ":all:",
    ...args,
  ]);
const keyring =
  system.keyring &&
  JSON.parse(fs.readFileSync("package-lock.json")).packages[
    "node_modules/@napi-rs/keyring-" + system.keyring
  ];
// Python on Windows calls 64-bit Intel processors AMD64. So does uv 0.14, but uv
// 0.9 says x86_64. Accept both, or libraries go missing.
const lock = (await agentLock())
  .replaceAll("== 'AMD64'", "in 'AMD64 x86_64'")
  .replaceAll("in 'AMD64 x86'", "in 'AMD64 x86_64 x86'");
const deps = ["ruamel.yaml==0.18.16", "certifi==2026.10.19"];

const python = part(out, "python", system.python, (folder) =>
  unpack(
    folder,
    `https://github.com/astral-sh/python-build-standalone/releases/download/${release}/cpython-3.14.0%2B${release}-${system.platform}-install_only_stripped.tar.gz`,
    "sha256-" + system.python,
  ),
);

// cryptography stopped publishing Intel Mac builds in version 49, and older
// ones have known security holes. So build the locked version from source.
const openssl = {
  version: "3.5.10",
  hash: "sha256-809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03",
};
const pinned = /^cryptography==(?:.*\\\n)*.*\n/m;
async function cryptography(folder) {
  const oldest = { MACOSX_DEPLOYMENT_TARGET: "11.0" };
  const ssl = await part(out, "openssl", openssl.hash, async (partial) => {
    const source = partial + "-source";
    fs.rmSync(source, { recursive: true, force: true });
    fs.mkdirSync(source);
    await unpack(
      source,
      `https://github.com/openssl/openssl/releases/download/openssl-${openssl.version}/openssl-${openssl.version}.tar.gz`,
      openssl.hash,
    );
    const options = {
      cwd: source,
      env: { ...process.env, ...oldest },
      maxBuffer: 64 * 1024 * 1024,
    };
    await run(
      "perl",
      [
        "Configure",
        "darwin64-x86_64-cc",
        "no-shared",
        "no-module",
        "no-tests",
        "no-apps",
        "no-docs",
        "--prefix=/openssl",
        "--libdir=lib",
        "--openssldir=/private/etc/ssl",
      ],
      options,
    );
    await run("make", ["-j" + os.cpus().length], options);
    await run("make", ["install_dev", "DESTDIR=" + partial], options);
    fs.rmSync(source, { recursive: true, force: true });
  });
  const file = path.join(out, "cryptography.txt");
  fs.writeFileSync(file, lock.match(pinned)[0]);
  await run("rustup", ["target", "add", "x86_64-apple-darwin"]);
  await run(
    "uv",
    [
      "pip",
      "install",
      "--target",
      folder,
      "--python",
      path.join(await python, "bin/python3"),
      "--no-deps",
      "--no-binary",
      "cryptography",
      // A cached copy may hold another OpenSSL.
      "--no-cache",
      "-r",
      file,
    ],
    {
      env: {
        ...process.env,
        ...oldest,
        CARGO_BUILD_TARGET: "x86_64-apple-darwin",
        OPENSSL_DIR: path.join(ssl, "openssl"),
        OPENSSL_STATIC: "1",
      },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

await Promise.all([
  python,
  motion(target),
  keyring &&
    part(out, "keyring", keyring.integrity, (folder) =>
      unpack(folder, keyring.resolved, keyring.integrity),
    ),
  part(out, "agent-deps", lock, async (folder) => {
    const mac = target === "darwin-x64";
    if (mac && !pinned.test(lock)) throw Error("No cryptography in the lock");
    const file = path.join(out, "agent-lock.txt");
    fs.writeFileSync(file, mac ? lock.replace(pinned, "") : lock);
    await wheels(folder, ["--no-deps", "-r", file]);
    if (mac) await cryptography(folder);
  }),
  part(out, "deps", deps.join("\n"), (folder) => wheels(folder, deps)),
]);
// Every library in the app on this computer has to be there too.
const names = (folder) =>
  fs
    .readdirSync(folder)
    .filter((name) => name.endsWith(".dist-info"))
    .map((name) => name.split("-")[0]);
const absent = {
  // Reporting that Hermes itself leaves out on Intel Macs.
  "darwin-x64": ["nemo_relay"],
  // Terminals work differently on Windows.
  "win32-x64": ["ptyprocess"],
}[target];
const there = [
  ...names(path.join(out, "agent-deps")),
  ...names(path.join(out, "deps")),
];
const missing = names(".build/agent-deps").filter(
  (name) => !there.includes(name) && !absent.includes(name),
);
if (missing.length)
  throw Error("Missing for " + target + ": " + missing.join(", "));
console.log("Runtime for " + target + " ready in " + out);
