// Regenerate the README snapshot without publishing a token or account names.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const repository = "zeroweight-ai/open-desktop-companion";
const days = execFileSync(
  "gh",
  [
    "api",
    "--paginate",
    "-H",
    "Accept: application/vnd.github.star+json",
    `repos/${repository}/stargazers?per_page=100`,
    "--jq",
    ".[].starred_at[:10]",
  ],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
)
  .split(/\s+/)
  .filter(Boolean)
  .sort();
const today = new Date().toISOString().slice(0, 10);
const start = days[0] || today;
const span = Math.max(86400000, Date.parse(today) - Date.parse(start));
const x = (day) =>
  32 + Math.round((888 * (Date.parse(day) - Date.parse(start))) / span);
const counts = new Map();
for (const day of days) counts.set(day, (counts.get(day) || 0) + 1);
let total = 0;
let line = "M32 142";
for (const [day, count] of counts) {
  total += count;
  line += ` H${x(day)} V${142 - Math.round((76 * total) / days.length)}`;
}
const title = `${total.toLocaleString("en-US")} GitHub star${total === 1 ? "" : "s"}`;
writeFileSync(
  "docs/images/stars.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 186" width="960" height="186">
  <title>${title} as of ${today} UTC</title>
  <rect x="6" y="6" width="951" height="177" rx="22" fill="#1b1715" stroke="#ffffff" stroke-width="4"/>
  <rect x="4" y="4" width="944" height="170" rx="20" fill="#ffffff" stroke="#1b1715" stroke-width="4"/>
  <path fill="#ffd166" stroke="#1b1715" stroke-width="2.5" stroke-linejoin="round" d="M44 20l4 8 9 1-6.5 6.5L52 45l-8-4-8 4 1.5-9.5L31 29l9-1z"/>
  <g font-family="Arial,sans-serif" fill="#1b1715">
    <text x="69" y="41" font-weight="bold" font-size="24">${title}</text>
    <text x="920" y="39" font-size="16" text-anchor="end">Updated ${today} UTC</text>
    <path stroke="#ffb3cb" stroke-dasharray="4 5" d="M32 66H920M32 104H920M32 142H920"/>
    ${
      total
        ? `<path d="${line} H920" stroke="#ff4f36" stroke-width="5" fill="none"/>
    <circle cx="920" cy="66" r="5" fill="#ff4f36" stroke="#1b1715" stroke-width="2"/>`
        : '<text x="480" y="111" text-anchor="middle" font-size="18" fill="#5f5853">History begins with the first star.</text>'
    }
${Date.parse(today) - Date.parse(start) >= 86400000 ? `<text x="32" y="164" font-size="16">${start}</text>` : ""}
    <text x="920" y="164" text-anchor="end" font-size="16">${today}</text>
  </g>
</svg>\n`,
);
