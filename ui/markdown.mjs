import MarkdownIt from "markdown-it";

// Keep model output inert, including remote tracking images and local file links.
const markdown = new MarkdownIt({
  html: false,
  breaks: true,
  linkify: true,
}).disable("image");
markdown.validateLink = (url) => /^https?:\/\//i.test(url);
export const renderMarkdown = (text) => markdown.render(text);
