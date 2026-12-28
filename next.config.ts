import type { NextConfig } from "next";
const config: NextConfig = {
  // The research rules are read from here by lib/connector.ts, so they have to travel with it.
  outputFileTracingIncludes: { "/mcp": ["./AGENTS.md", "./.claude/skills/genealogy-research/SKILL.md", "./.claude/skills/genealogy-research/references/*.md"] },
  // The research helper’s questions moved to the tree.
  redirects: async () => [{ source: "/helper", destination: "/", permanent: false }],
  headers: async () => [{ source: "/(.*)", headers: [
    { key: "X-Robots-Tag", value: "noindex, nofollow" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  ] },
  // The map's outlines and the face finder. Their addresses carry a version, so a phone can keep them: change it when a file changes.
  { source: "/:file(land.json|borders/.*|faces/.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }],
};
export default config;
