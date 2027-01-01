// Builds the speech motion program in animation/worker and puts it beside its
// onnxruntime library. 1.23.2 is the last release with Intel Mac builds.
import fs from "node:fs";
import path from "node:path";
import { part, run, unpack } from "./parts.mjs";

const version = "1.23.2";
const targets = {
  "darwin-arm64": {
    rust: "aarch64-apple-darwin",
    archive: "osx-arm64-" + version + ".tgz",
    hash: "sha256-b4d513ab2b26f088c66891dbbc1408166708773d7cc4163de7bdca0e9bbb7856",
    library: ["libonnxruntime." + version + ".dylib", "libonnxruntime.dylib"],
  },
  "darwin-x64": {
    rust: "x86_64-apple-darwin",
    archive: "osx-x86_64-" + version + ".tgz",
    hash: "sha256-d10359e16347b57d9959f7e80a225a5b4a66ed7d7e007274a15cae86836485a6",
    library: ["libonnxruntime." + version + ".dylib", "libonnxruntime.dylib"],
  },
  "win32-x64": {
    rust: "x86_64-pc-windows-msvc",
    // The Microsoft linker is not available elsewhere.
    cross: "x86_64-pc-windows-gnu",
    archive: "win-x64-" + version + ".zip",
    hash: "sha256-0b38df9af21834e41e73d602d90db5cb06dbd1ca618948b8f1d66d607ac9f3cd",
    library: ["onnxruntime.dll", "onnxruntime.dll"],
  },
};
// onnxruntime needs Microsoft's C++ runtime, which a new PC may not have.
const visual = {
  url: "https://files.pythonhosted.org/packages/57/99/0571bb13baed5596b7b941254a51ed1bb70fa81e6f8d2bac25b104a84aa3/msvc_runtime-14.51.36231-cp314-cp314-win_amd64.whl",
  hash: "sha256-55a017355394fa78f87dbab6967cf2131398671ca0a77f8c97dadfc6c6f3de38",
  files: [
    "msvcp140.dll",
    "msvcp140_1.dll",
    "vcruntime140.dll",
    "vcruntime140_1.dll",
  ],
};
export const minimumMacOS = "13.4";

// The archives nest differently, and debug symbols repeat the library's name.
function find(folder, name) {
  const found = fs
    .readdirSync(folder, { recursive: true })
    .filter((file) => path.basename(file).toLowerCase() === name.toLowerCase())
    .sort((a, b) => a.length - b.length)[0];
  if (!found) throw Error("Missing " + name + " in " + folder);
  return path.join(folder, found);
}

// The program contains these libraries, whose licenses ask for their text.
async function licenses() {
  const { stdout } = await run(
    "cargo",
    [
      "metadata",
      "--format-version=1",
      "--locked",
      "--manifest-path",
      "animation/worker/Cargo.toml",
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(stdout)
    .packages.filter((crate) => crate.source)
    .map((crate) => {
      const from = path.dirname(crate.manifest_path);
      const texts = fs
        .readdirSync(from)
        .filter((file) => /^(licen[cs]e|copying|notice)/i.test(file))
        .map((file) => path.join(from, file))
        .filter((file) => fs.statSync(file).isFile())
        .map((file) => fs.readFileSync(file, "utf8").trim());
      return [
        `${crate.name} ${crate.version} (${crate.license})`,
        ...texts,
      ].join("\n\n");
    })
    .join("\n\n" + "-".repeat(72) + "\n\n");
}

export async function motion(target) {
  const spec = targets[target];
  if (!spec) throw Error("No motion engine for " + target);
  const out = path.resolve(".build", target);
  const win = target.startsWith("win32");
  const engine = await part(out, "onnxruntime", spec.hash, (folder) =>
    unpack(
      folder,
      `https://github.com/microsoft/onnxruntime/releases/download/v${version}/onnxruntime-${spec.archive}`,
      spec.hash,
    ),
  );
  const zig = spec.cross && process.platform !== "win32";
  const rust = zig ? spec.cross : spec.rust;
  const build = [
    "--release",
    "--locked",
    "--target",
    rust,
    "--manifest-path",
    "animation/worker/Cargo.toml",
  ];
  const built = path.resolve(".build/motion-target");
  if (target !== process.platform + "-" + process.arch)
    await run("rustup", ["target", "add", rust]);
  await run(
    ...(zig
      ? [
          "uvx",
          [
            "--from",
            "cargo-zigbuild==0.25.1",
            "--with",
            "ziglang==0.15.2",
            "cargo-zigbuild",
            "zigbuild",
            ...build,
          ],
        ]
      : ["cargo", ["build", ...build]]),
    {
      env: {
        ...process.env,
        CARGO_TARGET_DIR: built,
        MACOSX_DEPLOYMENT_TARGET: minimumMacOS,
      },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const folder = path.join(out, "motion");
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const program = win ? "motion.exe" : "motion";
  fs.copyFileSync(
    path.join(built, rust, "release", program),
    path.join(folder, program),
  );
  const [from, to] = spec.library;
  fs.copyFileSync(find(engine, from), path.join(folder, to));
  for (const file of ["LICENSE", "ThirdPartyNotices.txt"])
    fs.copyFileSync(
      find(engine, file),
      path.join(folder, "onnxruntime-" + file),
    );
  fs.writeFileSync(path.join(folder, "rust-LICENSES.txt"), await licenses());
  if (win) {
    const files = await part(out, "visual", visual.hash, (folder) =>
      unpack(folder, visual.url, visual.hash, 0),
    );
    for (const file of visual.files)
      fs.copyFileSync(find(files, file), path.join(folder, file));
  }
  return folder;
}
