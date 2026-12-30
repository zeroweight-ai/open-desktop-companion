const validId = (id) => typeof id === "string" && /^[\w-]{8,80}$/.test(id);

// Why a request was refused, in one word the voice list can explain.
// ElevenLabs answers 401 both for a wrong key and for one without permission.
async function problem(response) {
  const text = await response.text().catch(() => "");
  if (response.status === 403 || text.includes("missing_permissions"))
    return "access";
  if (response.status === 401 || text.includes("API_KEY_INVALID")) return "key";
  return "service";
}

module.exports = async function voices(request, getKey, send = fetch) {
  const { provider, draftKey, clone } = request;
  if (!["Cartesia", "ElevenLabs", "Gemini"].includes(provider)) throw Error();
  const key = draftKey ?? (await getKey(provider));
  if (!key) throw Error("key");
  const cartesia = provider === "Cartesia";
  const gemini = provider === "Gemini";
  const googleUrl = "https://generativelanguage.googleapis.com/v1beta/voices";
  const headers = gemini
    ? { "x-goog-api-key": key, "Content-Type": "application/json" }
    : cartesia
      ? { Authorization: "Bearer " + key, "Cartesia-Version": "2026-08-14" }
      : { "xi-api-key": key };
  async function call(url, body) {
    let response;
    try {
      response = await send(url, {
        method: body ? "POST" : "GET",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(body ? 90000 : 15000),
      });
    } catch {
      throw Error("offline");
    }
    if (!response.ok) throw Error(await problem(response));
    return response.json();
  }
  if (clone) {
    const { name, audio, format, consent } = clone;
    if (
      consent !== true ||
      !name?.trim() ||
      name.length > 80 ||
      !["wav", "mp3"].includes(format) ||
      !(audio instanceof ArrayBuffer) ||
      !audio.byteLength ||
      audio.byteLength > 10 * 1024 ** 2
    )
      throw Error();
    if (gemini) {
      const { recording } = clone;
      if (
        format !== "wav" ||
        !(recording instanceof ArrayBuffer) ||
        !recording.byteLength ||
        recording.byteLength > 10 * 1024 ** 2
      )
        throw Error();
      const wav = (bytes) => ({
        mime_type: "audio/wav",
        data: Buffer.from(bytes).toString("base64"),
      });
      const data = await call(
        googleUrl,
        JSON.stringify({
          store: true,
          voice: {
            model: "gemini-3.8-flash-tts",
            type: "replicated",
            display_name: name,
            replicated: {
              source_audio: wav(audio),
              consent_audio: wav(recording),
            },
          },
        }),
      );
      if (!validId(data.id)) throw Error();
      return { id: data.id, name, custom: true };
    }
    const body = new FormData();
    body.set("name", name);
    if (cartesia) body.set("language", "en");
    body.set(
      cartesia ? "clip" : "files",
      new Blob([audio], {
        type: format === "wav" ? "audio/wav" : "audio/mpeg",
      }),
      "sample." + format,
    );
    const data = await call(
      cartesia
        ? "https://api.cartesia.ai/voices/clone"
        : "https://api.elevenlabs.io/v1/voices/add",
      body,
    );
    const id = cartesia ? data.id : data.voice_id;
    if (!validId(id)) throw Error();
    return {
      id,
      name,
      custom: true,
      verification: !!data.requires_verification,
    };
  }
  if (gemini) {
    const url = new URL(googleUrl);
    url.searchParams.set("page_size", "200");
    if (request.cursor) url.searchParams.set("page_token", request.cursor);
    const data = await call(url);
    return {
      items: data.voices
        .filter((v) => /^[\w-]{2,80}$/.test(v.id))
        .map((v) => ({
          id: v.id,
          name: v.display_name || v.id,
          custom: ["replicated", "prompted"].includes(v.type),
          detail: [v.language_code, v.accent, v.gender, v.type]
            .filter(Boolean)
            .join(" · "),
        })),
      cursor: data.next_page_token,
    };
  }
  const url = new URL(
    cartesia
      ? "https://api.cartesia.ai/voices?limit=100"
      : "https://api.elevenlabs.io/v2/voices?page_size=100",
  );
  if (request.cursor)
    url.searchParams.set(
      cartesia ? "starting_after" : "next_page_token",
      request.cursor,
    );
  const data = await call(url);
  const items = (cartesia ? data.data : data.voices)
    .map((v) => ({
      id: cartesia ? v.id : v.voice_id,
      name: v.name,
      custom: cartesia ? !!v.is_owner : v.category !== "premade",
      detail: (cartesia
        ? [v.language, v.gender]
        : [v.labels?.accent, v.labels?.gender, v.category]
      )
        .filter(Boolean)
        .join(" · "),
    }))
    .filter((v) => validId(v.id) && typeof v.name === "string");
  return {
    items,
    cursor: data.has_more
      ? cartesia
        ? data.next_page || data.data.at(-1)?.id
        : data.next_page_token
      : null,
  };
};
