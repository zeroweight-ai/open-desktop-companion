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
  zera: { prompt: "64c2b2a88c08c51f", knowledge: "dee44be5a4889f6e" },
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
module.exports = { refresh };
