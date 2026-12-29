export const limit = 5;
export const tag = (id) => `[Image #${id}]`;

export function insertTags(input, images) {
  const start = input.selectionStart,
    end = input.selectionEnd;
  const before = input.value.slice(0, start),
    after = input.value.slice(end);
  const tags = images.map((image) => tag(image.id)).join(" ");
  const insert =
    (/\S$/.test(before) ? " " : "") + tags + (/^\s/.test(after) ? "" : " ");
  if (before.length + insert.length + after.length > input.maxLength)
    throw Error("Make room for the image tags first.");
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

export function attachments(input, picker, attach, tray, notice) {
  let version = 0,
    images = [],
    busy = false;
  function draw() {
    tray.replaceChildren();
    attach.disabled = busy || images.length === limit;
    for (const image of images) {
      const remove = document.createElement("button");
      const preview = new Image();
      preview.src = image.url;
      preview.alt = "";
      remove.title = "Remove " + tag(image.id);
      remove.setAttribute("aria-label", remove.title);
      remove.append(preview, "#" + image.id + " ×");
      remove.onclick = () => {
        input.value = input.value.replaceAll(tag(image.id), "");
        sync();
        input.focus();
      };
      tray.append(remove);
    }
  }
  function sync() {
    images = images.filter((image) => input.value.includes(tag(image.id)));
    draw();
  }
  async function add(files) {
    if (!files.length || busy) return;
    if (images.length + files.length > limit)
      return notice("Attach up to five images per message.");
    const draft = version;
    busy = true;
    input.readOnly = true;
    draw();
    try {
      const added = [];
      let id = 1;
      for (const file of files) {
        while (input.value.includes(tag(id))) id++;
        added.push({ id: id++, url: await jpeg(file) });
        if (draft !== version) return;
      }
      insertTags(input, added);
      images.push(...added);
      sync();
      notice("");
    } catch (error) {
      if (draft === version) notice(error.message);
    } finally {
      if (draft === version) {
        busy = input.readOnly = false;
        draw();
        input.focus();
      }
    }
  }
  attach.onclick = () => picker.click();
  picker.onchange = () => {
    add([...picker.files]);
    picker.value = "";
  };
  input.addEventListener("input", sync);
  input.onpaste = (event) => {
    const files = [...event.clipboardData.files];
    if (files.length) {
      event.preventDefault();
      add(files);
    }
  };
  return {
    get busy() {
      return busy;
    },
    get images() {
      return images;
    },
    restore(value) {
      version++;
      busy = input.readOnly = false;
      images = value;
      sync();
    },
  };
}
