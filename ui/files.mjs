// Reads dropped, pasted or chosen files into something every AI service accepts.
const MB = 1024 * 1024;
export const textLimit = 100000;
const image = /^image\/(?:jpeg|png|webp|gif)$/;
const audio = /\.(?:mp3|m4a|wav|aac|aiff?|flac|ogg|oga|opus|webm)$/i;

export const isImage = (file) => image.test(file.type);

// Text in any language, but never a binary file shown as text.
export function decodeText(bytes) {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const wide =
    a === 0xff && b === 0xfe
      ? "utf-16le"
      : a === 0xfe && b === 0xff
        ? "utf-16be"
        : null;
  try {
    const text = new TextDecoder(wide || "utf-8", { fatal: true }).decode(
      bytes,
    );
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

async function pdfText(bytes) {
  const pdf = await import("./pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  const task = pdf.getDocument({
    data: bytes,
    cMapUrl: new URL("cmaps/", import.meta.url).href,
    cMapPacked: true,
  });
  try {
    const book = await task.promise;
    let text = "";
    for (let n = 1; n <= book.numPages && text.length <= textLimit; n++) {
      const { items } = await (await book.getPage(n)).getTextContent();
      const page = items
        .map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : ""))
        .join("")
        .trim();
      if (page) text += "[Page " + n + "]\n" + page + "\n\n";
    }
    return text.trim();
  } catch (error) {
    if (error?.name === "PasswordException")
      throw Error(
        "This PDF has a password. Remove it, then add the PDF again.",
      );
    throw Error("This PDF couldn’t be read.");
  } finally {
    await task.destroy();
  }
}

// `path` is empty for pasted data. `tasks` says whether the companion can open
// files itself, and `transcribe` turns a recording into text.
export async function readFile(file, { path, tasks, transcribe }) {
  const item = { name: file.name || "File", path: path || undefined };
  const keep = (text) => ({
    ...item,
    text: text.slice(0, textLimit),
    ...(text.length > textLimit && { shortened: true }),
  });
  if (audio.test(item.name)) {
    if (file.size > 100 * MB) throw Error("Choose a recording up to 100 MB.");
    return keep(await transcribe(item.name, await file.arrayBuffer()));
  }
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(item.name);
  if (file.size <= (pdf ? 50 : 10) * MB) {
    // Folders have no contents to read here.
    const bytes = await file.arrayBuffer().catch(() => null);
    const text = bytes && (pdf ? await pdfText(bytes) : decodeText(bytes));
    if (text?.trim()) return keep(text);
    if (bytes && !bytes.byteLength) throw Error(item.name + " is empty.");
  }
  if (tasks && path) return item;
  if (pdf)
    throw Error(
      "No text was found in " + item.name + ". Add pictures of its pages.",
    );
  throw Error(
    tasks
      ? item.name + " can’t be read. Drag the file in from its folder."
      : "Turn on “Do tasks on this computer” in Settings to add " +
          item.name +
          ".",
  );
}
