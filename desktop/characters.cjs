const { personas, cast } = require("./personas.cjs");

// New profiles start with the first character.
const defaults = {
  mizune: {
    name: "Mizune",
    idle: "playful",
    reach: "sometimes",
    ...personas.mizune,
  },
  kinako: {
    name: "Kinako",
    idle: "energetic",
    reach: "often",
    ...personas.kinako,
  },
  yumi: { name: "Yumi", idle: "playful", reach: "often", ...personas.yumi },
  yukina: { name: "Yukina", idle: "cool", reach: "rarely", ...personas.yukina },
  ryo: { name: "Ryo", idle: "calm", reach: "rarely", ...personas.ryo },
  zyrelle: {
    name: "Zyrelle",
    idle: "elegant",
    reach: "sometimes",
    ...personas.zyrelle,
  },
  miyura: {
    name: "Miyura",
    idle: "dreamy",
    reach: "sometimes",
    ...personas.miyura,
  },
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

// How often a character writes first: often, sometimes, rarely or never.
function reach(id, profile) {
  return profile?.reach || defaults[id]?.reach || "sometimes";
}

function portrait(id, profile) {
  return (
    profile.cover || (profile.avatar ? "mark.png" : "../" + id + ".cover.webp")
  );
}

// Gemini voices for characters without a voice of their own. They need no
// migration, and people who speak through another service keep that service.
const geminiVoices = {
  yumi: "Zephyr",
  mizune: "Zephyr",
  kinako: "Zephyr",
  yukina: "Zephyr",
  ryo: "Puck",
  zyrelle: "Zephyr",
  miyura: "Zephyr",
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

// Everyone in the app, for characters who mention or ask one another. Renamed
// or replaced built-ins are listed by name only.
function roster(characters = {}) {
  return Object.entries(characters)
    .map(([id, { name, avatar }]) => {
      const known = !avatar && defaults[id]?.name === name && cast[id];
      return "- " + name + (known ? ": " + known : "");
    })
    .join("\n");
}

module.exports = {
  roster,
  defaults,
  upgrade,
  idle,
  reach,
  portrait,
  defaultVoice,
  speech,
  instructions,
};
