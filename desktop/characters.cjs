const defaults = {
  yumi: { name: "Yumi" },
  mizune: { name: "Mizune" },
};

function portrait(id, profile) {
  return (
    profile.cover || (profile.avatar ? "mark.png" : "../" + id + ".cover.webp")
  );
}

function speech(settings, id) {
  const voice = settings.characters?.[id]?.voice;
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

module.exports = { defaults, portrait, speech, instructions };
