// Turns one attached recording into text with the user's listening service.
const types = {
  mp3: "audio/mp3",
  m4a: "audio/m4a",
  wav: "audio/wav",
  aac: "audio/aac",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  flac: "audio/flac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
  webm: "audio/webm",
};

// Every service detects the language, which may differ from the user's own.
const services = {
  async Deepgram(call, key, { bytes, type }) {
    const response = await call(
      "https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&detect_language=true",
      {
        headers: { Authorization: "Token " + key, "Content-Type": type },
        body: bytes,
      },
    );
    const { results } = await response.json();
    return results.channels[0].alternatives[0].transcript;
  },
  async ElevenLabs(call, key, { bytes, type, name }) {
    const body = new FormData();
    body.append("model_id", "scribe_v2");
    body.append("file", new Blob([bytes], { type }), name);
    const response = await call("https://api.elevenlabs.io/v1/speech-to-text", {
      headers: { "xi-api-key": key },
      body,
    });
    return (await response.json()).text;
  },
  // Gemini reads recordings from its temporary file store.
  async Gemini(call, key, { bytes, type }) {
    const google = "https://generativelanguage.googleapis.com/";
    const headers = { "x-goog-api-key": key };
    const json = { ...headers, "Content-Type": "application/json" };
    const start = await call(google + "upload/v1beta/files", {
      headers: {
        ...json,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
        "X-Goog-Upload-Header-Content-Type": type,
      },
      body: JSON.stringify({ file: { display_name: "recording" } }),
    });
    const target = start.headers.get("x-goog-upload-url");
    if (!target?.startsWith(google)) throw Error();
    const uploaded = await call(target, {
      headers: {
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: bytes,
    });
    let { file } = await uploaded.json();
    if (!/^files\/[\w-]+$/.test(file?.name)) throw Error();
    const url = google + "v1beta/" + file.name;
    try {
      while (file.state === "PROCESSING") {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        file = await (await call(url, { method: "GET", headers })).json();
      }
      const response = await call(google + "v1beta/interactions", {
        headers: json,
        body: JSON.stringify({
          model: "gemini-transcribe-1",
          input: [{ type: "audio", uri: file.uri, mime_type: type }],
          store: false,
        }),
      });
      const { steps } = await response.json();
      return steps
        .filter((step) => step.type === "model_output")
        .flatMap((step) => step.content || [])
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("");
    } finally {
      // Google removes it after two days if this fails.
      await call(url, { method: "DELETE", headers }).catch(() => {});
    }
  },
};

module.exports = async function transcribe(
  { name, bytes },
  provider,
  getKey,
  send = fetch,
) {
  const type = types[String(name).split(".").pop().toLowerCase()];
  if (
    !type ||
    !Object.hasOwn(services, provider) ||
    !(bytes instanceof ArrayBuffer) ||
    !bytes.byteLength ||
    bytes.byteLength > 100 * 1024 ** 2
  )
    return { error: "This recording can’t be read." };
  const key = await getKey(provider).catch(() => null);
  if (!key)
    return { error: "Connect " + provider + " in Settings to add recordings." };
  const signal = AbortSignal.timeout(300000);
  let status;
  async function call(url, options) {
    const response = await send(url, {
      method: "POST",
      redirect: "error",
      signal,
      ...options,
    });
    if (!response.ok) {
      status ??= response.status;
      throw Error();
    }
    return response;
  }
  try {
    const text = await services[provider](call, key, { bytes, type, name });
    return text.trim()
      ? { text: text.trim() }
      : { error: "No speech was found in this recording." };
  } catch {
    if (status === 401)
      return { error: provider + " didn’t accept your key. Connect it again." };
    if ([402, 429].includes(status))
      return { error: provider + " says you’ve reached a usage limit." };
    return {
      error: provider + " couldn’t read this recording. Try again in a moment.",
    };
  }
};
