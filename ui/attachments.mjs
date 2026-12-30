import { isImage, readFile } from "./files.mjs";

export const limit = 5;
// Pictures have a `url`. Other files have a `name`.
export const tag = ({ id, name }) => `[${name ? "File" : "Image"} #${id}]`;

export function insertTags(input, images) {
  const start = input.selectionStart,
    end = input.selectionEnd;
  const before = input.value.slice(0, start),
    after = input.value.slice(end);
  const tags = images.map(tag).join(" ");
  const insert =
    (/\S$/.test(before) ? " " : "") + tags + (/^\s/.test(after) ? "" : " ");
  if (before.length + insert.length + after.length > input.maxLength)
    throw Error("Make room for the attachments first.");
  input.setRangeText(insert, start, end, "end");
}

async function jpeg(file) {
  if (
    !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
      file.type,
    ) ||
    file.size > 20 * 1024 * 1024
  )
    throw Error("Choose JPEG, PNG, WebP or GIF files up to 20 MB each.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error("Could not read this image.");
  try {
    const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.86);
    if (url.length > 4000000) throw Error("Try a smaller image.");
    return url;
  } finally {
    bitmap.close();
  }
}

// Copied web pages and documents carry a picture of themselves next to the text.
export function pastedFiles(data) {
  const files = [...data.files];
  const rich = data.types.includes("text/html") && data.getData("text/plain");
  return rich && files.every(isImage) ? [] : files;
}

// `pickers` pairs each file input with its menu button.
export function attachments(input, pickers, tray, notice, options) {
  let version = 0,
    items = [],
    busy = "";
  function chip(label, remove) {
    const button = document.createElement("button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.onclick = remove;
    tray.append(button);
    return button;
  }
  function named(name) {
    const text = document.createElement("span");
    text.className = "fileName";
    text.textContent = name;
    return text;
  }
  function draw() {
    tray.replaceChildren();
    for (const [, button] of pickers)
      button.disabled = !!busy || items.length === limit;
    for (const item of items) {
      const button = chip("Remove " + (item.name || tag(item)), () => {
        input.value = input.value.replaceAll(tag(item), "");
        sync();
        input.focus();
      });
      if (item.url) {
        const preview = new Image();
        preview.src = item.url;
        preview.alt = "";
        button.append(preview, "#" + item.id + " ×");
      } else button.append(named(item.name), "File #" + item.id + " ×");
    }
    if (busy)
      chip("Cancel adding " + busy, () => {
        version++;
        busy = "";
        input.readOnly = false;
        draw();
        input.focus();
      }).append(named(busy), "Reading… ×");
  }
  function sync() {
    items = items.filter((item) => input.value.includes(tag(item)));
    draw();
  }
  async function add(files) {
    if (!files.length) return;
    if (busy) return notice("Wait for " + busy + " to finish, then try again.");
    if (items.length + files.length > limit)
      return notice("Attach up to five pictures or files per message.");
    const draft = version;
    input.readOnly = true;
    notice("");
    try {
      const added = [];
      for (const file of files) {
        busy = file.name || "file";
        draw();
        const item = isImage(file)
          ? { url: await jpeg(file) }
          : await readFile(file, options(file));
        if (draft !== version) return;
        item.id = 1;
        while (
          input.value.includes(tag(item)) ||
          added.some((other) => tag(other) === tag(item))
        )
          item.id++;
        added.push(item);
      }
      const length = [...items, ...added].reduce(
        (sum, item) => sum + (item.text?.length || 0),
        0,
      );
      if (length > 200000)
        throw Error("These files are too long to send together. Add fewer.");
      insertTags(input, added);
      items.push(...added);
      // The message bar in the floating input shows the same draft.
      input.dispatchEvent(new Event("input"));
      const short = added.filter((item) => item.shortened);
      if (short.length)
        notice(
          "Only the beginning of " +
            short.map((item) => item.name).join(" and ") +
            " fits in a message.",
        );
    } catch (error) {
      if (draft === version) notice(error.message);
    } finally {
      if (draft === version) {
        busy = "";
        input.readOnly = false;
        draw();
        input.focus();
      }
    }
  }
  for (const [picker, button] of pickers) {
    button.onclick = () => picker.click();
    picker.onchange = () => {
      add([...picker.files]);
      picker.value = "";
    };
  }
  input.addEventListener("input", sync);
  input.onpaste = (event) => {
    const files = pastedFiles(event.clipboardData);
    if (files.length) {
      event.preventDefault();
      add(files);
    }
  };
  return {
    add,
    get busy() {
      return !!busy;
    },
    get items() {
      return items;
    },
    restore(value) {
      version++;
      busy = "";
      input.readOnly = false;
      items = value;
      sync();
    },
  };
}

// Files can be dropped anywhere in the window, except while a dialog is open.
export function dropZone(view, drop) {
  const accepts = (event) =>
    event.dataTransfer?.types.includes("Files") &&
    !document.querySelector("dialog[open]");
  const show = (on) => view.classList.toggle("dropping", on);
  window.addEventListener("dragover", (event) => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    show(true);
  });
  window.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) show(false);
  });
  window.addEventListener("drop", (event) => {
    show(false);
    if (!accepts(event)) return;
    event.preventDefault();
    drop([...event.dataTransfer.files]);
  });
}
