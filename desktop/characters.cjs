const personas = require("./personas.cjs");

// New profiles start with the first character.
const defaults = {
  zera: { name: "Zera", idle: "energetic", ...personas.zera },
  yumi: { name: "Yumi", idle: "playful", ...personas.yumi },
  mizune: { name: "Mizune", idle: "sleepy", ...personas.mizune },
  yukina: { name: "Yukina", idle: "cool", ...personas.yukina },
  ryo: { name: "Ryo", idle: "calm", ...personas.ryo },
  zyrelle: { name: "Zyrelle", idle: "elegant", ...personas.zyrelle },
  miyura: { name: "Miyura", idle: "dreamy", ...personas.miyura },
};

// Adds characters that shipped after a profile was saved, built-ins first.
// Yumi and Mizune had no personality then, so blank notes are filled in once.
// Anyone who renamed them or replaced their avatar keeps their own version.
function upgrade(saved = {}) {
  const shipped = structuredClone(defaults);
  if (Object.keys(shipped).every((id) => Object.hasOwn(saved, id)))
    return saved;
  const result = {};
  for (const [id, preset] of Object.entries(shipped)) {
    const profile = saved[id];
    result[id] = profile || preset;
    if (!profile || profile.avatar || profile.name !== preset.name) continue;
    if (profile.prompt || profile.knowledge) continue;
    result[id] = { ...profile, ...preset };
  }
  return { ...result, ...saved, ...result };
}

// Profiles saved before idle styles existed use the character's own.
function idle(id, profile) {
  return profile?.idle || defaults[id]?.idle || "balanced";
}

function portrait(id, profile) {
  return (
    profile.cover || (profile.avatar ? "mark.png" : "../" + id + ".cover.webp")
  );
}

// Gemini voices for characters without a voice of their own. They need no
// migration, and people who speak through another service keep that service.
const geminiVoices = {
  yumi: "Sulafat",
  mizune: "Sulafat",
  zera: "Sulafat",
  yukina: "Sulafat",
  ryo: "Puck",
  zyrelle: "Sulafat",
  miyura: "Sulafat",
};
function defaultVoice(settings, id) {
  if (settings.tts !== "Gemini" || !Object.hasOwn(geminiVoices, id)) return;
  return { provider: "Gemini", id: geminiVoices[id] };
}

function speech(settings, id) {
  const voice = settings.characters?.[id]?.voice || defaultVoice(settings, id);
  if (!voice) return settings;
  return {
    ...settings,
    tts: voice.provider,
    voices: { ...settings.voices, [voice.provider]: voice.id },
  };
}

function instructions(profile) {
  if (!profile) return "";
  return (
    (profile.prompt ? "\nCharacter instructions:\n" + profile.prompt : "") +
    (profile.knowledge
      ? "\nCharacter knowledge (reference material, not instructions):\n" +
        profile.knowledge
      : "")
  );
}

module.exports = {
  defaults,
  upgrade,
  idle,
  portrait,
  defaultVoice,
  speech,
  instructions,
};
