import { mkdirSync, writeFileSync } from "node:fs";

// 自绘 GitHub Stats / Most Used Languages 卡片，避免依赖 github-readme-stats 等境外服务。
const login = process.env.GITHUB_LOGIN || "karlmoriaty";
const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;
if (!token) {
  console.error("GITHUB_TOKEN or PROFILE_TOKEN is required");
  process.exit(1);
}

const query = `query($login: String!) {
  user(login: $login) {
    login
    followers { totalCount }
    following { totalCount }
    repositories(first: 100, ownerAffiliations: [OWNER], isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 12, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
    }
  }
}`;

const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: `bearer ${token}`,
    "Content-Type": "application/json",
    "User-Agent": "profile-stats-cards",
  },
  body: JSON.stringify({ query, variables: { login } }),
});
const payload = await response.json();
if (!response.ok || payload.errors) {
  console.error(JSON.stringify(payload.errors || payload, null, 2));
  process.exit(1);
}

const user = payload.data.user;
const repos = user.repositories.nodes.filter(Boolean);
const totalStars = repos.reduce((sum, repo) => sum + (repo.stargazerCount || 0), 0);

const languageMap = new Map();
for (const repo of repos) {
  for (const edge of repo.languages?.edges ?? []) {
    const name = edge.node.name;
    const prev = languageMap.get(name) || { size: 0, color: edge.node.color || "#8b949e" };
    prev.size += edge.size;
    languageMap.set(name, prev);
  }
}
const languageTotal = [...languageMap.values()].reduce((sum, item) => sum + item.size, 0) || 1;
const topLanguages = [...languageMap.entries()]
  .map(([name, item]) => ({ name, color: item.color, pct: (item.size / languageTotal) * 100 }))
  .sort((a, b) => b.pct - a.pct)
  .slice(0, 7);

const stats = {
  stars: totalStars,
  followers: user.followers.totalCount,
  following: user.following.totalCount,
  repos: user.repositories.totalCount,
  commits: user.contributionsCollection.totalCommitContributions,
  prs: user.contributionsCollection.totalPullRequestContributions,
  issues: user.contributionsCollection.totalIssueContributions,
};

const themes = {
  light: { bg: "#ffffff", border: "#d0d7de", title: "#0969da", text: "#57606a", strong: "#1f2328", track: "#eaeef2" },
  dark: { bg: "#0d1117", border: "#30363d", title: "#2f81f7", text: "#8b949e", strong: "#e6edf3", track: "#21262d" },
};

const W = 420;
const H = 152;

const esc = (v) =>
  String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function fontTag() {
  return '<style>text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}</style>';
}

function frame(theme, label) {
  const c = themes[theme];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">`,
    fontTag(),
    `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="6" fill="${c.bg}" stroke="${c.border}"/>`,
  ];
}

function statsSvg(theme) {
  const c = themes[theme];
  const cols = [16, 156, 296];
  const rows = [
    { y: 74, labelY: 93, cells: [["Stars", stats.stars], ["Followers", stats.followers], ["Repos", stats.repos]] },
    { y: 118, labelY: 137, cells: [["Commits (1y)", stats.commits], ["Pull Requests", stats.prs], ["Issues", stats.issues]] },
  ];
  const parts = frame(theme, "GitHub Stats");
  parts.push(`<text x="16" y="32" fill="${c.title}" font-size="14" font-weight="600">GitHub Stats</text>`);
  for (const row of rows) {
    row.cells.forEach(([label, value], index) => {
      const x = cols[index];
      parts.push(
        `<text x="${x}" y="${row.y}" fill="${c.strong}" font-size="20" font-weight="600">${esc(value)}</text>`,
      );
      parts.push(
        `<text x="${x}" y="${row.labelY}" fill="${c.text}" font-size="11">${esc(label)}</text>`,
      );
    });
  }
  parts.push("</svg>");
  return parts.join("");
}

function languagesSvg(theme) {
  const c = themes[theme];
  const parts = frame(theme, "Most Used Languages");
  parts.push(`<text x="16" y="32" fill="${c.title}" font-size="14" font-weight="600">Most Used Languages</text>`);
  const barMax = 170;
  topLanguages.forEach((lang, index) => {
    const y = 54 + index * 13.5;
    const width = Math.max(4, (lang.pct / 100) * barMax);
    parts.push(`<rect x="16" y="${y}" width="${barMax}" height="7" rx="3.5" fill="${c.track}"/>`);
    parts.push(`<rect x="16" y="${y}" width="${width.toFixed(1)}" height="7" rx="3.5" fill="${esc(lang.color)}"/>`);
    parts.push(`<text x="${16 + barMax + 10}" y="${y + 7}" fill="${c.strong}" font-size="11">${esc(lang.name)}</text>`);
    parts.push(
      `<text x="${W - 16}" y="${y + 7}" fill="${c.text}" font-size="11" text-anchor="end">${lang.pct.toFixed(1)}%</text>`,
    );
  });
  parts.push("</svg>");
  return parts.join("");
}

for (const theme of ["light", "dark"]) {
  const dir = `assets/stats/${theme}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/github-stats.svg`, statsSvg(theme), "utf8");
  writeFileSync(`${dir}/top-languages.svg`, languagesSvg(theme), "utf8");
}

console.log(
  `stats cards written: stars=${stats.stars} repos=${stats.repos} followers=${stats.followers} commits1y=${stats.commits}; languages=${topLanguages.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(", ")}`,
);
