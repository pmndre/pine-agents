#!/usr/bin/env node
// Zero-dependency generator for `.well-known/ai-catalog.json` (ARD v1.0 / AI Catalog v0.9).
// Output matches `pine catalog export-ard --publisher pmndre.dev --host pmndre.dev
// --bundle-base-url https://github.com/pmndre/pine-agents/releases/latest/download`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ARD_CATALOG_REL = ".well-known/ai-catalog.json";
export const ARD_SPEC_VERSION = "0.9";
export const ARD_PUBLISHER = "pmndre.dev";
export const ARD_HOST = "pmndre.dev";
export const ARD_BUNDLE_BASE_URL = "https://github.com/pmndre/pine-agents/releases/latest/download";
export const MEDIA_AGENT_PLUGINS_ZIP = "application/agent-plugins+zip";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function listBundleSkills(bundleDir) {
  const skillsRoot = path.join(bundleDir, "skills");
  if (!fs.existsSync(skillsRoot) || !fs.statSync(skillsRoot).isDirectory()) return [];
  return fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(skillsRoot, entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function listBundleMcpServers(bundleDir) {
  const mcpPath = path.join(bundleDir, "mcp.json");
  if (!fs.existsSync(mcpPath) || !fs.statSync(mcpPath).isFile()) return [];
  const raw = JSON.parse(fs.readFileSync(mcpPath, "utf8"));
  if (!isPlainObject(raw) || !isPlainObject(raw.mcpServers)) return [];
  return Object.keys(raw.mcpServers).sort((a, b) => a.localeCompare(b));
}

export function buildAiCatalogDocument(repoRoot = REPO_ROOT, opts = {}) {
  const publisher = (opts.publisher ?? ARD_PUBLISHER).trim().toLowerCase().replace(/[^a-z0-9.-]+/g, "");
  const host = opts.host ?? ARD_HOST;
  const bundleBaseUrl = (opts.bundleBaseUrl ?? ARD_BUNDLE_BASE_URL).replace(/\/+$/, "");

  const marketplacePath = path.join(repoRoot, "marketplace.json");
  const marketplace = JSON.parse(fs.readFileSync(marketplacePath, "utf8"));
  const plugins = Array.isArray(marketplace.plugins) ? marketplace.plugins : [];

  const entries = plugins.map((plugin) => {
    const bundleDir = path.resolve(repoRoot, plugin.source);
    const manifestPath = path.join(bundleDir, "plugin.json");
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {};

    const name = plugin.name ?? manifest.name;
    const version = manifest.version ?? plugin.version;
    const description = plugin.description ?? manifest.description;
    const tags = Array.isArray(plugin.tags) && plugin.tags.length ? plugin.tags : undefined;
    const skills = listBundleSkills(bundleDir);
    const mcpServers = listBundleMcpServers(bundleDir);
    const capabilities = [...skills, ...mcpServers.map((m) => `mcp:${m}`)];
    const versionSuffix = version ? `-${version}` : "";

    return {
      identifier: `urn:air:${publisher}:${name}:plugin`,
      displayName: name,
      type: MEDIA_AGENT_PLUGINS_ZIP,
      url: `${bundleBaseUrl}/${name}${versionSuffix}.pine-agent.zip`,
      ...(version ? { version } : {}),
      ...(description ? { description } : {}),
      ...(capabilities.length ? { capabilities } : {}),
      ...(tags ? { tags } : {}),
    };
  });

  return {
    specVersion: ARD_SPEC_VERSION,
    ...(host ? { host } : {}),
    entries,
  };
}

export function serializeAiCatalogDocument(doc) {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  const doc = buildAiCatalogDocument(REPO_ROOT);
  const serialized = serializeAiCatalogDocument(doc);
  const outPath = path.join(REPO_ROOT, ARD_CATALOG_REL);

  if (args.has("--stdout")) {
    process.stdout.write(serialized);
  } else if (args.has("--check")) {
    if (!fs.existsSync(outPath)) {
      console.error(`${ARD_CATALOG_REL}: missing (run "node scripts/export-ard.mjs")`);
      process.exit(1);
    }
    const existing = fs.readFileSync(outPath, "utf8");
    if (existing !== serialized) {
      console.error(`${ARD_CATALOG_REL}: out of sync with marketplace.json (run "node scripts/export-ard.mjs")`);
      process.exit(1);
    }
    console.log(`OK: ${ARD_CATALOG_REL} is in sync (${doc.entries.length} entries, specVersion ${doc.specVersion})`);
  } else {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, serialized, "utf8");
    console.log(`Wrote ${ARD_CATALOG_REL} (${doc.entries.length} entries, specVersion ${doc.specVersion})`);
  }
}
