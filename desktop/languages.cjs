// Languages each transcription service understands, shared by the main process
// and the bundled panel. Keys are the app's codes, values are what the service
// expects. Checked against the official documentation on December 29, 2026.
const same = (codes) =>
  Object.fromEntries(codes.split(" ").map((code) => [code, code]));
const languages = {
  // flux-general-multi-v1.5
  Deepgram: {
    ...same(
      "af ar be bn bs bg ca hr cs da nl en et fi fr gl de el gu he hi hu id it ja kn ko lv lt mk ms mr no fa pl pt ro ru sr sk sl es sv ta te th tr uk vi xh zu",
    ),
    zh: "zh-CN",
    yue: "zh-HK",
    fil: "tl",
  },
  // ISO 639-1, or 639-3 where there is no shorter code
  ElevenLabs: same(
    "af am ar hy as ast az be bn bs bg my yue ca ceb ny hr cs da nl en et fil fi fr ff gl lg ka de el gu ha he hi hu is ig id ga it ja jv kea kn kk km ko ku ky lo lv ln lt luo lb mk ms ml mt zh mi mr mn ne nso no oc or ps fa pl pt pa ro ru sr sn sd si sk sl so es sw sv ta tg te th tr uk ur uz vi cy wo xh zu",
  ),
  Gemini: Object.fromEntries(
    "af-ZA ja-JP am-ET jv-ID ar-EG kea-CV hy-AM kn-IN as-IN kk-KZ az-AZ ko-KR be-BY ky-KG bn-BD lv-LV ln-CD bs-BA lt-LT bg-BG mk-MK ms-MY my-MM ml-IN yue-Hant-HK mt-MT ca-ES mr-IN km-KH mn-MN hr-HR ne-NP cs-CZ da-DK or-IN nl-NL pl-PL pt-BR en-US pa-IN et-EE fa-IR ro-RO fil-PH ru-RU fi-FI sr-RS fr-FR sd-Arab-IN gl-ES sk-SK ka-GE sl-SI de-DE es-419 el-GR gu-IN sw-KE ha-NG sv-SE he-IL tg-TJ hi-IN te-IN hu-HU th-TH is-IS tr-TR id-ID uk-UA it-IT uz-UZ vi-VN"
      .split(" ")
      .map((tag) => [tag.split("-")[0], tag])
      .concat([
        ["zh", "cmn-Hans-CN"],
        ["no", "nb-NO"],
      ]),
  ),
};
// Undefined means automatic, also for a language this service doesn't know.
function codeFor(provider, language) {
  const codes = languages[provider];
  return codes && Object.hasOwn(codes, language) ? codes[language] : undefined;
}
// What the microphone listens for in a chat: the user's own choice there, else
// what the chat is written in, else whatever the service hears.
function spoken(chat, provider) {
  return (
    [chat?.language, chat?.heard?.code].find((code) =>
      codeFor(provider, code),
    ) || "auto"
  );
}
// Worked out again after 1, 2, 4, 8… messages, so a changed chat is noticed
// with only a handful of requests.
function unheard(chat) {
  const lines = chat.rows.filter((row) => row.text).length;
  return !chat.language && lines > 0 && lines >= 2 * (chat.heard?.lines || 0)
    ? lines
    : 0;
}
module.exports = { languages, codeFor, spoken, unheard };
