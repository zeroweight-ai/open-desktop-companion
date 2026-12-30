// Free, read-only requests that tell a mistyped key from a working one before it
// is saved. Anything short of a clear rejection passes, because restricted keys
// and busy services can fail these lookups and still work for chat or speech.
const bearer = (key) => ({ Authorization: "Bearer " + key });
const checks = {
  OpenAI: (key) => ["https://api.openai.com/v1/models", bearer(key)],
  Claude: (key) => [
    "https://api.anthropic.com/v1/models",
    { "x-api-key": key, "anthropic-version": "2023-06-01" },
  ],
  DeepSeek: (key) => ["https://api.deepseek.com/models", bearer(key)],
  Gemini: (key) => [
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
    { "x-goog-api-key": key },
  ],
  Deepgram: (key) => [
    "https://api.deepgram.com/v1/auth/token",
    { Authorization: "Token " + key },
  ],
  ElevenLabs: (key) => [
    "https://api.elevenlabs.io/v1/voices",
    { "xi-api-key": key },
  ],
  Cartesia: (key) => [
    "https://api.cartesia.ai/voices?limit=1",
    { ...bearer(key), "Cartesia-Version": "2026-08-14" },
  ],
};

module.exports = async function checkKey(provider, key, send = fetch) {
  if (!Object.hasOwn(checks, provider)) throw Error();
  // Header values must be printable ASCII. Pasted prose never is a key.
  if (typeof key !== "string" || !/^[\x21-\x7e]{8,1024}$/.test(key))
    return "invalid";
  const [url, headers] = checks[provider](key);
  let response, body;
  try {
    response = await send(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (response.ok) return "ok";
    body = await response.text();
  } catch {
    return "offline";
  }
  // ElevenLabs also answers 401 when a valid key lacks a permission.
  if (response.status === 401)
    return body.includes("missing_permissions") ? "ok" : "invalid";
  if (response.status === 400 && body.includes("API_KEY_INVALID"))
    return "invalid";
  return "ok";
};
