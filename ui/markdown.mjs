import MarkdownIt from "markdown-it";

// Keep model output inert, including remote tracking images. Links to files on
// this computer have no address. The panel passes their path to the main process,
// which only shows the file in its folder.
const markdown = new MarkdownIt({
  html: false,
  breaks: true,
  linkify: true,
}).disable("image");
markdown.validateLink = (url) => /^https?:\/\//i.test(url);

// Models write paths as they are, and Markdown stops at the first space in them.
// So [label](/a path/file (1).pdf) is read here, up to the matching bracket.
const local = /^(?:file:\/\/|sandbox:\/|~?\/(?!\/)|[a-z]:[\\/])/i;
function destination(text, start) {
  let depth = 1;
  for (let i = start; i < text.length && text[i] !== "\n"; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")" && --depth === 0) return i;
  }
  return -1;
}
markdown.inline.ruler.before("link", "file", (state, silent) => {
  const { src, pos } = state;
  if (src[pos] !== "[") return false;
  const close = state.md.helpers.parseLinkLabel(state, pos, true);
  if (close < 0 || src[close + 1] !== "(") return false;
  const end = destination(src, close + 2);
  if (end < 0) return false;
  const path = src
    .slice(close + 2, end)
    .trim()
    .replace(/\s+"[^"]*"$/, "")
    .replace(/^<(.*)>$/, "$1");
  if (!local.test(path)) return false;
  if (!silent) {
    const max = state.posMax;
    const open = state.push("link_open", "a", 1);
    open.attrs = [
      ["href", "#"],
      ["data-file", path],
      ["title", path],
    ];
    state.pos = pos + 1;
    state.posMax = close;
    state.linkLevel++;
    state.md.inline.tokenize(state);
    state.linkLevel--;
    state.push("link_close", "a", -1);
    state.posMax = max;
  }
  state.pos = end + 1;
  return true;
});
export const renderMarkdown = (text) => markdown.render(text);
