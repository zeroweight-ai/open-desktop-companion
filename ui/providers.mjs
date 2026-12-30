export const providers = {
  llm: ["OpenAI", "Claude", "DeepSeek"],
  tts: ["Gemini", "Cartesia", "ElevenLabs"],
  asr: ["Deepgram", "ElevenLabs", "Gemini"],
};
// One key from these covers both listening and speaking.
export const voiceServices = providers.tts.filter((p) =>
  providers.asr.includes(p),
);
export const accounts = ["OpenAI"];
export const voiceDefaults = {
  Gemini: "Kore",
  Cartesia: "a0e99841-438c-4a64-b679-ae501e7d6091",
  ElevenLabs: "EXAVITQu4vr4xnSDxMaL",
};
export const keyPages = {
  OpenAI: "https://platform.openai.com/api-keys",
  Claude: "https://platform.claude.com/settings/keys",
  DeepSeek: "https://platform.deepseek.com/api_keys",
  Gemini: "https://aistudio.google.com/apikey",
  Deepgram: "https://console.deepgram.com/",
  ElevenLabs: "https://elevenlabs.io/app/developers/api-keys",
  Cartesia: "https://play.cartesia.ai/keys",
};

export function isConnected(connections, settings, role) {
  const account = settings.methods?.[role] === "account";
  return connections[account ? "accounts" : "keys"].includes(settings[role]);
}

// Settings that turn on listening and speaking with one service. Anything that
// already works keeps its current service.
export function withVoice(settings, provider, { tts, asr }) {
  const next = structuredClone(settings);
  next.methods ??= {};
  if (!tts && providers.tts.includes(provider)) {
    next.tts = provider;
    next.methods.tts = "key";
  }
  if (!asr && providers.asr.includes(provider)) {
    next.asr = provider;
    next.methods.asr = "key";
  }
  next.voices = { ...voiceDefaults, ...next.voices };
  return next;
}

// Models that answer without thinking first, best for chatting first.
// Checked against OpenAI's model pages on December 30, 2026.
export const quickModels = ["gpt-6.1-terra", "gpt-6-luna"];
export function firstModel(models = []) {
  return (
    quickModels.find((slug) => models.some((m) => m.slug === slug)) ||
    models[0]?.slug
  );
}
