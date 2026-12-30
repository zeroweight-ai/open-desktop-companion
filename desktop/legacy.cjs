// Saved profiles hold a copy of the text they shipped with. Replace copies that
// were never edited, so existing users get new personalities too. Only the main
// process loads this file.
const { createHash } = require("node:crypto");
const { defaults } = require("./characters.cjs");
const print = (text) =>
  createHash("sha256").update(text.trim()).digest("hex").slice(0, 16);
// Text shipped before the app went open source.
const shipped = {
  yumi: { prompt: "7761442e91b65d2a", knowledge: "0538eb09236cd39d" },
  mizune: { prompt: "1cd554e849b39d48", knowledge: "5e39ad2781434e88" },
  yukina: { prompt: "f7032a24c3827197", knowledge: "b41a51d06dd5fbd4" },
  ryo: { prompt: "a6254e88b3366917", knowledge: "651e19fc101de613" },
  zyrelle: { prompt: "a48f64bc170fcdbd", knowledge: "9336faaa6fa18de9" },
  miyura: { prompt: "56cc0c06da1352b6", knowledge: "db27316b69adf9c1" },
};
const about = "432c34c7e8e32b2b";
function refresh(characters) {
  for (const [id, old] of Object.entries(shipped)) {
    const profile = characters[id];
    if (!profile) continue;
    for (const field of ["prompt", "knowledge"])
      if (profile[field] && print(profile[field]) === old[field])
        profile[field] = defaults[id][field];
  }
  // Edited knowledge keeps its edits but loses the outdated company notes.
  for (const profile of Object.values(characters))
    if (profile.knowledge)
      profile.knowledge = profile.knowledge.replace(
        /### ZEROWEIGHT\n(?:- .*(?:\n|$))+\n*/,
        (block) => (print(block) === about ? "" : block),
      );
  return characters;
}
// Mizune shipped with half-closed eyes. Open them once in saved profiles, so
// anyone who picks Sleepy later keeps it.
function wake(state) {
  if (state.awake) return;
  state.awake = true;
  const profile = state.settings.characters.mizune;
  if (
    profile?.idle === "sleepy" &&
    profile.name === "Mizune" &&
    !profile.avatar
  )
    profile.idle = defaults.mizune.idle;
}
// Zera no longer ships, so her model is gone. Her chats and memories are set
// aside in the file rather than deleted. Anyone who gave her their own avatar
// keeps her as a character of their own.
function retire(state) {
  const { settings } = state,
    profile = settings.characters?.zera,
    rows = state.history?.zera;
  if (!profile && !rows?.length) return;
  const mine = (state.chats || []).filter((chat) => chat.character === "zera");
  if (profile?.avatar) {
    const id = crypto.randomUUID();
    settings.characters[id] = profile;
    if (settings.character === "zera") settings.character = id;
    if (state.bonds?.zera) state.bonds[id] = state.bonds.zera;
    for (const chat of mine) {
      chat.character = id;
      for (const row of chat.rows) if (row.character) row.character = id;
    }
  } else {
    state.retired = {
      ...state.retired,
      zera: { profile, bond: state.bonds?.zera, chats: mine, history: rows },
    };
    state.chats = state.chats?.filter((chat) => !mine.includes(chat));
    if (settings.character === "zera")
      settings.character = Object.keys(defaults)[0];
  }
  delete settings.characters?.zera;
  delete state.bonds?.zera;
  delete state.history?.zera;
}
// Deepgram only listens now. Characters who spoke with it use the usual voice.
function quiet({ settings }) {
  if (settings.tts === "Deepgram") {
    settings.tts = "Gemini";
    delete settings.methods?.tts;
  }
  delete settings.voices?.Deepgram;
  for (const profile of Object.values(settings.characters))
    if (profile.voice?.provider === "Deepgram") delete profile.voice;
}
// ChatGPT sign-in used to pick a model that always thinks first. Move to the
// quick one once, if the plan has it. A model chosen after that stays.
function quicken(state, models) {
  if (state.quickModel || !models.length) return false;
  state.quickModel = true;
  const quick = "gpt-6.1-terra";
  if (
    state.settings.model === "gpt-6.2-sol" &&
    models.some(({ slug }) => slug === quick)
  )
    state.settings.model = quick;
  return true;
}
module.exports = { refresh, wake, retire, quiet, quicken };
