// Gemini streams PCM per transcript. Serialize sentences to preserve playback order.
module.exports = function geminiTTS(
  a,
  secret,
  voice = "Kore",
  send,
  timeout,
  done,
) {
  if (!/^[a-z]{2,40}$/i.test(voice)) throw Error();
  a.controller = new AbortController();
  const { signal } = a.controller;
  let pending = Promise.resolve(),
    played = false,
    finished = false;

  async function speak(text) {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": secret,
        },
        signal,
        body: JSON.stringify({
          model: "gemini-3.8-flash-tts",
          input: [{ type: "user_input", content: [{ type: "text", text }] }],
          response_format: { type: "audio" },
          generation_config: { speech_config: [{ voice }] },
          stream: true,
          store: false,
        }),
      },
    );
    if (!response.ok || !response.body) throw Error();
    let buffer = "",
      received = false;
    function line(raw) {
      if (!raw.startsWith("data:")) return;
      const data = raw.slice(5).trim();
      if (!data || data === "[DONE]") return;
      const event = JSON.parse(data);
      if (
        event.error ||
        ["error", "interaction.failed"].includes(event.event_type)
      )
        throw Error();
      if (event.event_type !== "step.delta" || event.delta?.type !== "audio")
        return;
      const bytes = Buffer.from(event.delta.data, "base64");
      if (!bytes.length || bytes.length % 2) throw Error();
      received = played = true;
      timeout(30000);
      return send("pcm", new Uint8Array(bytes));
    }
    for await (const chunk of response.body.pipeThrough(
      new TextDecoderStream(),
    )) {
      if (signal.aborted) return;
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop();
      for (const raw of lines) await line(raw);
    }
    if (signal.aborted) return;
    await line(buffer);
    if (!received) throw Error();
  }
  return ({ kind, data }) => {
    if (finished) return;
    finished = kind === "finish";
    pending = pending
      .then(async () => {
        if (signal.aborted) return;
        timeout(30000);
        if (data?.trim()) await speak(data.trim());
        if (signal.aborted || kind !== "finish") return;
        if (!played) throw Error();
        send("done");
        done();
      })
      .catch(a.fail);
  };
};
