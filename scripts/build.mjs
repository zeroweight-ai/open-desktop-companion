import { desktopIcon } from "./icon.mjs";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { execFileSync as run } from "node:child_process";
import { build } from "esbuild";
const rev = "7927b03e7f8790966cdc82a7cc921fbb63342622";
const animation = path.resolve(process.env.ZW_ANIMATION_DIR || "animation");
const models = path.resolve(process.env.ZW_MODELS_DIR || "models");
const require = createRequire(import.meta.url);
const characters = Object.keys(require("../desktop/characters.cjs").defaults);
const modelFiles = characters.flatMap((id) => [
  id + ".oac",
  id + ".cover.webp",
]);
// Each character has a folder, such as models/yumi/yumi.oac.
const modelPath = (name) => path.join(models, name.split(".")[0], name);
for (const [variable, file] of Object.entries({
  ZW_ANIMATION_DIR: path.join(animation, "render/retarget.ts"),
  ZW_MODELS_DIR: modelFiles.map(modelPath),
})) {
  const missing = [file].flat().find((name) => !fs.existsSync(name));
  if (missing)
    throw Error(
      `Missing ${missing}. Set ${variable} for a full build (docs/guide.md), or run npm test without these assets.`,
    );
}
const cp = (a, b) =>
  fs.cpSync(a, b, { recursive: true, verbatimSymlinks: true });
fs.mkdirSync("dist", { recursive: true });
const win = process.platform === "win32";
if (process.argv.includes("--setup")) {
  if (!fs.existsSync(".build/hermes/.git")) {
    run("git", ["init", ".build/hermes"]);
    run(
      "git",
      [
        "-C",
        ".build/hermes",
        "fetch",
        "--depth=1",
        "https://github.com/NousResearch/hermes-agent.git",
        rev,
      ],
      { stdio: "inherit" },
    );
    run("git", ["-C", ".build/hermes", "checkout", "--detach", "FETCH_HEAD"]);
  }
  run(
    "uv",
    [
      "python",
      "install",
      "3.14.0",
      "--install-dir",
      ".build/python",
      "--no-bin",
    ],
    { stdio: "inherit" },
  );
}
const source =
  ".build/python/" +
  fs.readdirSync(".build/python").find((n) => n.startsWith("cpython-3.14.0-"));
const exe = win ? "/python.exe" : "/bin/python3";
if (process.argv.includes("--setup"))
  run(
    "uv",
    [
      "pip",
      "install",
      "--target",
      ".build/deps",
      "--python",
      source + exe,
      "ruamel.yaml==0.18.16",
      "certifi==2026.10.19",
    ],
    { stdio: "inherit" },
  );
if (
  run("git", ["-C", ".build/hermes", "rev-parse", "HEAD"]).toString().trim() !==
  rev
)
  throw Error("Unexpected Hermes revision");
if (process.argv.includes("--setup")) {
  run(
    "uv",
    [
      "pip",
      "install",
      "--target",
      ".build/motion-deps",
      "--python",
      source + exe,
      "-r",
      "workers/motion-requirements.txt",
    ],
    { stdio: "inherit" },
  );
}
if (
  process.argv.includes("--setup") ||
  !fs.existsSync("dist/motion-deps/onnxruntime")
)
  cp(".build/motion-deps", "dist/motion-deps");
cp("workers/motion_worker.py", "dist/motion_worker.py");
for (const file of ["__init__.py", "runtime.py", "frames.py", "face_motion.py"])
  cp(path.join(animation, "motion", file), "dist/motion/" + file);
const bundle = "checkpoints/";
// Left by builds that kept the models one folder deeper.
fs.rmSync("dist/checkpoints/motion_generator", {
  recursive: true,
  force: true,
});
for (const file of [
  "audio_encoder.onnx",
  "motion_generator.onnx",
  "styles.npz",
  "model.json",
])
  cp(path.join(animation, bundle, file), "dist/" + bundle + file);
await build({
  entryPoints: [path.join(animation, "render/retarget.ts")],
  outfile: "dist/retarget.cjs",
  bundle: true,
  format: "cjs",
  platform: "node",
});
await build({
  stdin: {
    contents: 'export { autoUpdater } from "electron-updater";',
    resolveDir: ".",
  },
  outfile: "dist/windows-updater.cjs",
  bundle: true,
  format: "cjs",
  platform: "node",
  external: ["electron"],
});
// Export Hermes's resolved core set, including its dependency overrides.
if (process.argv.includes("--setup")) {
  run(
    "uvx",
    [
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
      ".build/agent-lock.txt",
    ],
    { stdio: "inherit" },
  );
  run(
    "uv",
    [
      "pip",
      "install",
      "--target",
      ".build/agent-deps",
      "--python",
      source + exe,
      "--no-deps",
      "-r",
      ".build/agent-lock.txt",
    ],
    { stdio: "inherit" },
  );
}
cp(".build/agent-deps", "dist/agent-deps");
cp("workers/hermes_worker.py", "dist/hermes_worker.py");
const runtime = [
  "agent",
  "tools",
  "hermes_cli",
  "gateway",
  "tui_gateway",
  "cron",
  "acp_adapter",
  "plugins",
  "providers",
  "hermes_platform",
  "hermes_agent",
  "pm",
  "persistence",
  "session_rules",
  "utils",
  "browser",
  "speech",
  "approval",
  "bots",
  "terminal_backends",
  "skills",
  "locales",
  "pyproject.toml",
];
for (const file of fs.readdirSync(".build/hermes"))
  if (runtime.includes(file) || file.endsWith(".py"))
    cp(".build/hermes/" + file, "dist/hermes/" + file);
cp("workers/worker.py", ".build/worker.py");
run(source + exe, ["-IB", ".build/worker.py", "--stage"]);
cp("workers/worker.py", "dist/worker.py");
if (!fs.existsSync("dist/python" + exe)) cp(source, "dist/python");
cp(".build/deps", "dist/deps");
cp(
  ".build/hermes/hermes_cli/local_runtime/catalog.json",
  "dist/hermes/hermes_cli/local_runtime/catalog.json",
);
cp(".build/hermes/LICENSE", "dist/hermes/LICENSE");
cp("node_modules/fflate/LICENSE", "dist/fflate-LICENSE");
cp("engine/LICENSE", "dist/VTubify-LICENSE");
cp("engine/THIRD_PARTY.md", "dist/VTubify-notices.md");
// Characters that no longer ship must not stay behind in the package.
for (const name of fs.readdirSync("dist"))
  if (/\.(oac|cover\.webp)$/.test(name) && !modelFiles.includes(name))
    fs.rmSync("dist/" + name);
for (const name of modelFiles) cp(modelPath(name), "dist/" + name);
cp("ui", "dist/ui");
const flags = "node_modules/circle-flags/";
const { languages } = require("../desktop/languages.cjs");
fs.mkdirSync("dist/ui/flags", { recursive: true });
// The set has no flag for these languages, so use where most speakers live.
const homes = {
  en: "us",
  yue: "hk",
  kea: "cv",
  luo: "ke",
  nso: "za",
  wo: "sn",
  ast: "es",
};
for (const code of new Set(Object.values(languages).flatMap(Object.keys))) {
  const file = homes[code] || "language/" + code;
  const found = [flags + "flags/" + file + ".svg", "ui/flags/auto.svg"].find(
    (path) => fs.existsSync(path),
  );
  // Reading follows the set's links between identical flags.
  fs.writeFileSync("dist/ui/flags/" + code + ".svg", fs.readFileSync(found));
}
cp(flags + "LICENSE.md", "dist/circle-flags-LICENSE.md");
await build({
  entryPoints: ["ui/panel.mjs"],
  outfile: "dist/ui/panel.mjs",
  external: ["./pdf.min.mjs"],
  bundle: true,
  format: "esm",
});
for (const dep of [
  "markdown-it",
  "linkify-it",
  "mdurl",
  "entities",
  "punycode.js",
  "uc.micro",
]) {
  const dir = path.join("node_modules", dep);
  const license = fs.readdirSync(dir).find((file) => /^LICENSE/i.test(file));
  cp(path.join(dir, license), "dist/markdown-licenses/" + dep + ".txt");
}
const pdf = "node_modules/pdfjs-dist/";
for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"])
  cp(pdf + "build/" + file, "dist/ui/" + file);
cp(pdf + "cmaps", "dist/ui/cmaps");
cp(pdf + "LICENSE", "dist/pdfjs-LICENSE");
const dsp = "node_modules/@ai-ecoverse/wasm-webrtc-audio-processing/";
cp(dsp + "dist/webrtc-audio-processing.wasm", "dist/ui/aec.wasm");
for (const file of ["LICENSE", "THIRD-PARTY-NOTICES.md"])
  cp(dsp + file, "dist/webrtc/" + file);
await build({
  entryPoints: ["ui/mic.js"],
  outfile: "dist/ui/mic.js",
  bundle: true,
  format: "esm",
});
fs.writeFileSync(
  "dist/ui/app-icon.png",
  desktopIcon(fs.readFileSync("ui/mark.png")),
);
await build({
  entryPoints: ["ui/bubble.js"],
  outfile: "dist/ui/bubble.js",
  bundle: true,
  minify: true,
});
await build({
  entryPoints: ["ui/avatar.js"],
  outfile: "dist/ui/avatar.js",
  bundle: true,
  minify: true,
});
const probe = {
  v: 1,
  id: 1,
  model: "gpt-6.1-terra",
  character: "Yumi",
  history: [{ role: "user", text: "Hello" }],
};
const reply = JSON.parse(
  run("dist/python" + exe, ["-IB", "dist/worker.py"], {
    input: JSON.stringify(probe) + "\n",
  }),
);
if (reply.body?.messages.at(-1).content !== "Hello" || reply.body.tools)
  throw Error("Hermes probe failed");
console.log("Private Hermes request OK");
