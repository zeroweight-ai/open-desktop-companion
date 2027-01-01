const fs = require("node:fs");
const path = require("node:path");

// Turns a file link from a message into a path on this computer, or null. Network
// addresses are refused, because on Windows just looking at one sends the sign-in
// name to that computer.
module.exports = function localFile(
  link,
  home,
  { exists = fs.existsSync, platform = process.platform } = {},
) {
  if (typeof link !== "string" || link.length > 4096 || link.includes("\0"))
    return null;
  const win = platform === "win32";
  const system = win ? path.win32 : path.posix;
  const resolve = (text) => {
    let file = text
      .replace(/^file:\/\/(?:localhost(?=\/))?/i, "")
      .replace(/^sandbox:/i, "")
      .replace(/^~(?=[\\/])/, () => home);
    if (win) file = file.replace(/^\/(?=[a-z]:)/i, "");
    if (/^[\\/]{2}/.test(file) || !system.isAbsolute(file)) return null;
    // Without a drive letter, Windows would guess one.
    if (win && !/^[a-z]:[\\/]/i.test(file)) return null;
    return system.normalize(file);
  };
  const found = (text) => {
    const file = resolve(text);
    return file && exists(file) ? file : null;
  };
  let decoded = link;
  try {
    decoded = decodeURIComponent(link);
  } catch {}
  // A real name can contain %20, so try the path as written first.
  return found(link) ?? found(decoded);
};
