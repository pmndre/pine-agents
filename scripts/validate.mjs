#!/usr/bin/env node
// Zero-dependency validator for Pine agent catalog repositories (Node >= 22).
// Validates marketplace.json, Agent Plugins 1.0.0/1.1.0 bundles, dev.pmndre.pine/agent-template.json,
// skill frontmatter, path/symlink confinement, forbidden files, and secret patterns across the repo.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const AGENT_PLUGIN_SCHEMAS = new Set([
  "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
]);
const PINE_EXTENSION_KEY = "dev.pmndre.pine";
const PINE_TEMPLATE_REL = "dev.pmndre.pine/agent-template.json";

const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const MCP_NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ENV_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const GITLAB_REPO_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const MAX_LOCKED_SKILLS = 32;
const ENV_REF_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}|(?<!\\)(?<!\$)\$([A-Z_][A-Z0-9_]*)\b/g;
const BUILTIN_VARS = new Set(["PINE_WORKSPACE", "PINE_HOME", "PINE_ROOT", "PLUGIN_ROOT", "PLUGIN_DATA"]);
const SENSITIVE_KEY_RE = /(?:TOKEN|SECRET|API_?KEY|PRIVATE_?KEY|PASSWORD|PASSWD|AUTH|CREDENTIAL|BEARER)/i;

const VALID_TOOLS = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);
const VALID_THINKING = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const VALID_MODES = new Set(["auto", "safe", "manual", "bypass", "plan"]);
const VALID_SOURCE_TYPES = new Set([
  "folder", "mqtt", "webhook", "ftp", "telegram", "http", "command", "feed",
  "calendar", "stream", "mail", "slack", "matrix", "discord", "zulip", "smtp",
  "syslog", "system", "presence", "modbus", "serial", "onvif",
]);

const SECRET_PATTERNS = [
  { name: "secret key (sk-...)", re: /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/ },
  { name: "GitHub token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: "GitHub fine-grained token", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "private key block", re: /-{5}BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-{5}/ },
  { name: "literal Bearer token", re: /\bBearer\s+(?!\$\{)[A-Za-z0-9._~+/=-]{20,}\b/ },
  {
    name: "literal secret assignment",
    re: /(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|private[_-]?key)\s*[:=]\s*["']?(?!\$\{)[A-Za-z0-9._/+=-]{12,}["']?/i,
  },
];

const errors = [];

function fail(message) {
  errors.push(message);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function realish(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    const parent = path.dirname(resolved);
    if (parent === resolved) return resolved;
    return path.join(realish(parent), path.basename(resolved));
  }
}

function isInside(rootReal, candidateReal) {
  const rel = path.relative(rootReal, candidateReal);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function assertRelativePath(rel, label) {
  if (typeof rel !== "string" || !rel.trim()) {
    throw new Error(`${label}: path must be a non-empty relative path`);
  }
  if (rel.includes("\0") || rel.includes("\\")) {
    throw new Error(`${label}: invalid characters in path "${rel}"`);
  }
  if (path.isAbsolute(rel) || rel.startsWith("/") || rel.startsWith("~")) {
    throw new Error(`${label}: absolute path "${rel}" is not allowed`);
  }
  const parts = rel.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.length === 0 || parts.some((p) => p === "..")) {
    throw new Error(`${label}: path "${rel}" escapes root`);
  }
  return parts.join("/");
}

function resolveConfined(root, rel, label) {
  const clean = assertRelativePath(rel, label);
  const rootReal = realish(root);
  const resolved = path.resolve(root, clean);
  if (!isInside(rootReal, realish(resolved))) {
    throw new Error(`${label}: path "${rel}" escapes root`);
  }
  let cur = root;
  for (const seg of clean.split("/")) {
    cur = path.join(cur, seg);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      break;
    }
    if (st.isSymbolicLink()) {
      const linkTarget = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
      if (!isInside(rootReal, realish(linkTarget)) || !isInside(rootReal, realish(cur))) {
        throw new Error(`${label}: symlink "${rel}" escapes root`);
      }
    }
  }
  return resolved;
}

function checkNoEscapingSymlinks(root, label) {
  const rootReal = realish(root);
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) {
        const linkTarget = path.resolve(path.dirname(full), fs.readlinkSync(full));
        if (!isInside(rootReal, realish(linkTarget)) || !isInside(rootReal, realish(full))) {
          fail(`${label}: symlink "${path.relative(root, full)}" escapes root`);
        }
      } else if (st.isDirectory()) {
        walk(full);
      }
    }
  };
  walk(root);
}

function isBinaryBuffer(buf) {
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  return sample.includes(0);
}

function isForbiddenBundleFile(name) {
  const lower = name.toLowerCase();
  return (
    lower === ".env" ||
    lower.startsWith(".env.") ||
    lower === "user.md" ||
    lower === "memory.md" ||
    lower === "auth.json" ||
    lower === "sessions" ||
    lower.startsWith("oauth") ||
    lower.endsWith(".pem") ||
    lower.endsWith(".key")
  );
}

function collectEnvRefs(value, out) {
  if (typeof value === "string") {
    for (const match of value.matchAll(ENV_REF_RE)) {
      const name = match[1] ?? match[2];
      if (name && !BUILTIN_VARS.has(name)) out.add(name);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectEnvRefs(item, out);
    return;
  }
  if (isPlainObject(value)) {
    for (const v of Object.values(value)) collectEnvRefs(v, out);
  }
}

function checkSensitiveObjectEntries(obj, label) {
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === "string" && value.trim() && SENSITIVE_KEY_RE.test(key) && !value.includes("${")) {
      fail(`${label}.${key}: literal secret value is forbidden; use a \${VAR} placeholder`);
    }
  }
}

function checkPluginRootConfinement(value, label) {
  if (typeof value === "string") {
    const idx = value.indexOf("${PLUGIN_ROOT}");
    if (idx >= 0) {
      const after = value.slice(idx + "${PLUGIN_ROOT}".length);
      if (after.startsWith("/") || after.startsWith("\\")) {
        const tail = after.slice(1);
        if (tail) {
          try {
            assertRelativePath(tail, `${label} (\${PLUGIN_ROOT})`);
          } catch (err) {
            fail(err.message);
          }
        }
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) checkPluginRootConfinement(item, label);
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      checkPluginRootConfinement(v, `${label}.${k}`);
    }
  }
}

function readJsonFile(filePath, label) {
  if (!fs.existsSync(filePath)) {
    fail(`${label}: file not found`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    fail(`${label}: invalid JSON (${err.message})`);
    return null;
  }
}

function validateMcpJson(mcpPath, label, referencedEnv) {
  const raw = readJsonFile(mcpPath, label);
  if (!raw) return;
  if (!isPlainObject(raw)) {
    fail(`${label}: must be a JSON object`);
    return;
  }
  if (raw.mcpServers === undefined) return;
  if (!isPlainObject(raw.mcpServers)) {
    fail(`${label}: mcpServers must be an object`);
    return;
  }
  for (const [name, entry] of Object.entries(raw.mcpServers)) {
    const entryLabel = `${label}: mcpServers.${name}`;
    if (!MCP_NAME_RE.test(name) || Object.hasOwn(Object.prototype, name)) {
      fail(`${entryLabel}: invalid MCP server name`);
      continue;
    }
    if (!isPlainObject(entry)) {
      fail(`${entryLabel}: must be an object`);
      continue;
    }
    if (!entry.command && !entry.url && !entry.pine) {
      fail(`${entryLabel}: needs "command", "url", or "pine"`);
    }
    if (entry.args !== undefined && (!Array.isArray(entry.args) || entry.args.some((a) => typeof a !== "string"))) {
      fail(`${entryLabel}.args: must be an array of strings`);
    }
    if (entry.env !== undefined) {
      if (!isPlainObject(entry.env) || Object.values(entry.env).some((v) => typeof v !== "string")) {
        fail(`${entryLabel}.env: must be an object of strings`);
      } else {
        checkSensitiveObjectEntries(entry.env, `${entryLabel}.env`);
      }
    }
    if (entry.headers !== undefined) {
      if (!isPlainObject(entry.headers) || Object.values(entry.headers).some((v) => typeof v !== "string")) {
        fail(`${entryLabel}.headers: must be an object of strings`);
      } else {
        checkSensitiveObjectEntries(entry.headers, `${entryLabel}.headers`);
      }
    }
    if (typeof entry.url === "string") {
      try {
        const parsed = new URL(entry.url);
        const isLocalHttp =
          parsed.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
        if (parsed.protocol !== "https:" && !isLocalHttp) {
          fail(`${entryLabel}.url: must use https (or localhost http)`);
        }
      } catch {
        fail(`${entryLabel}.url: invalid URL`);
      }
    }
    if (typeof entry.cwd === "string" && !entry.cwd.startsWith("${")) {
      try {
        assertRelativePath(entry.cwd, `${entryLabel}.cwd`);
      } catch (err) {
        fail(err.message);
      }
    }
    checkPluginRootConfinement(entry, entryLabel);
    collectEnvRefs(entry, referencedEnv);
  }
}

function validateSkillDir(skillDir, expectedName, label) {
  const skillFile = path.join(skillDir, "SKILL.md");
  if (!fs.existsSync(skillFile) || !fs.statSync(skillFile).isFile()) {
    fail(`${label}: missing SKILL.md`);
    return;
  }
  const text = fs.readFileSync(skillFile, "utf8");
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    fail(`${label}/SKILL.md: missing YAML frontmatter`);
    return;
  }
  const frontmatter = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      frontmatter[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  if (frontmatter.name !== expectedName) {
    fail(`${label}/SKILL.md: frontmatter "name" (${frontmatter.name ?? "missing"}) must match directory "${expectedName}"`);
  }
  if (!frontmatter.description) {
    fail(`${label}/SKILL.md: frontmatter "description" must be non-empty`);
  }
}

function validateTemplate(templatePath, label, referencedEnv) {
  const raw = readJsonFile(templatePath, label);
  if (!raw) return null;
  if (!isPlainObject(raw)) {
    fail(`${label}: must be a JSON object`);
    return null;
  }

  if (raw.tools !== undefined) {
    if (!Array.isArray(raw.tools) || raw.tools.some((t) => typeof t !== "string" || !VALID_TOOLS.has(t))) {
      fail(`${label}.tools: must be an array of valid Pine tools (${[...VALID_TOOLS].join(", ")})`);
    }
  }
  if (raw.color !== undefined && typeof raw.color !== "string") {
    fail(`${label}.color: must be a string`);
  }
  if (raw.notify !== undefined && typeof raw.notify !== "boolean") {
    fail(`${label}.notify: must be a boolean`);
  }
  if (raw.model !== undefined && typeof raw.model !== "string") {
    fail(`${label}.model: must be a string`);
  }
  if (raw.thinking !== undefined && (typeof raw.thinking !== "string" || !VALID_THINKING.has(raw.thinking))) {
    fail(`${label}.thinking: must be one of ${[...VALID_THINKING].join(", ")}`);
  }
  if (raw.mode !== undefined && (typeof raw.mode !== "string" || !VALID_MODES.has(raw.mode))) {
    fail(`${label}.mode: must be one of ${[...VALID_MODES].join(", ")}`);
  }

  for (const key of ["sources", "routes", "schedules"]) {
    if (!Array.isArray(raw[key]) || raw[key].some((item) => !isPlainObject(item))) {
      fail(`${label}.${key}: must be an array of objects`);
    }
  }

  if (Array.isArray(raw.sources)) {
    for (let i = 0; i < raw.sources.length; i++) {
      const src = raw.sources[i];
      const sLabel = `${label}.sources[${i}]`;
      if (!isPlainObject(src)) continue;
      if (typeof src.name !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(src.name)) {
        fail(`${sLabel}.name: must be a lowercase source identifier`);
      }
      if (!src.type && !src.use) {
        fail(`${sLabel}: must specify "type" or "use"`);
      } else if (src.type && (typeof src.type !== "string" || !VALID_SOURCE_TYPES.has(src.type))) {
        fail(`${sLabel}.type: unknown Pine source type "${src.type}"`);
      }
      if (src.enabled !== false) {
        fail(`${sLabel}.enabled: catalog source templates must declare "enabled": false`);
      }
      checkSensitiveObjectEntries(src, sLabel);
      if (isPlainObject(src.headers)) checkSensitiveObjectEntries(src.headers, `${sLabel}.headers`);
      collectEnvRefs(src, referencedEnv);
    }
  }

  if (Array.isArray(raw.routes)) {
    for (let i = 0; i < raw.routes.length; i++) {
      if (isPlainObject(raw.routes[i])) collectEnvRefs(raw.routes[i], referencedEnv);
    }
  }

  if (Array.isArray(raw.schedules)) {
    for (let i = 0; i < raw.schedules.length; i++) {
      const sched = raw.schedules[i];
      const scLabel = `${label}.schedules[${i}]`;
      if (!isPlainObject(sched)) continue;
      if (typeof sched.name !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(sched.name)) {
        fail(`${scLabel}.name: must be a lowercase schedule identifier`);
      }
      const triggerCount = [sched.cron, sched.every, sched.at, sched.start === true ? true : undefined].filter(
        (v) => v !== undefined,
      ).length;
      if (triggerCount !== 1) {
        fail(`${scLabel}: must specify exactly one of cron, every, at, or start`);
      }
      if (typeof sched.task !== "string" || !sched.task.trim()) {
        fail(`${scLabel}.task: must be a non-empty string`);
      }
      collectEnvRefs(sched, referencedEnv);
    }
  }

  if (!Array.isArray(raw.requiredEnv) || raw.requiredEnv.some((v) => typeof v !== "string" || !ENV_NAME_RE.test(v))) {
    fail(`${label}.requiredEnv: must be an array of UPPER_SNAKE_CASE env var names`);
  } else {
    const declared = new Set(raw.requiredEnv);
    for (const ref of referencedEnv) {
      if (!declared.has(ref)) {
        fail(`${label}.requiredEnv: missing referenced env var "${ref}"`);
      }
    }
  }

  return raw;
}

function isPrivateHost(host) {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h === "::1" || h === "0.0.0.0") {
    return true;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function validateSkillsLock(lockPath, label) {
  const raw = readJsonFile(lockPath, label);
  if (!raw || !isPlainObject(raw)) {
    fail(`${label}: root must be a JSON object`);
    return [];
  }
  if (typeof raw.version !== "number" || !Number.isInteger(raw.version) || raw.version < 1) {
    fail(`${label}: "version" must be a positive integer`);
  }
  if (!isPlainObject(raw.skills)) {
    fail(`${label}: "skills" must be an object`);
    return [];
  }
  const entries = Object.entries(raw.skills);
  if (entries.length > MAX_LOCKED_SKILLS) {
    fail(`${label}: too many locked skills (${entries.length} > ${MAX_LOCKED_SKILLS})`);
  }
  const lockedNames = [];
  for (const [slug, item] of entries) {
    if (!NAME_RE.test(slug)) {
      fail(`${label}: invalid skill name "${slug}"`);
      continue;
    }
    if (!isPlainObject(item)) {
      fail(`${label}: skills.${slug} must be an object`);
      continue;
    }
    if (typeof item.source !== "string" || !item.source.trim()) {
      fail(`${label}: skills.${slug}.source must be a non-empty string`);
      continue;
    }
    const source = item.source.trim();
    if (source.startsWith("-") || /[\s\u0000-\u001f]/.test(source) || source.startsWith("ext::") || source.startsWith("fd::")) {
      fail(`${label}: unsafe source "${source}" for skill "${slug}"`);
      continue;
    }
    const rawType = typeof item.sourceType === "string" && item.sourceType.trim() ? item.sourceType.trim().toLowerCase() : undefined;
    if (rawType === "github" || (!rawType && GITHUB_REPO_RE.test(source))) {
      if (!GITHUB_REPO_RE.test(source) || source.split("/").some((s) => s === "." || s === "..")) {
        fail(`${label}: skills.${slug}.source "${source}" must be "owner/repo" for github`);
      }
    } else if (rawType === "gitlab") {
      if (!GITLAB_REPO_RE.test(source) || source.split("/").some((s) => s === "." || s === "..")) {
        fail(`${label}: skills.${slug}.source "${source}" must be "group/repo" for gitlab`);
      }
    } else if (rawType === "git" || (!rawType && source.startsWith("https://"))) {
      let parsed;
      try {
        parsed = new URL(source);
      } catch {
        parsed = null;
      }
      if (!parsed || parsed.protocol !== "https:" || !parsed.hostname) {
        fail(`${label}: skills.${slug}.source must be a public https:// git URL`);
      } else if (parsed.username || parsed.password) {
        fail(`${label}: skills.${slug}.source cannot contain embedded credentials`);
      } else if (isPrivateHost(parsed.hostname)) {
        fail(`${label}: skills.${slug}.source cannot target loopback, local, or private hosts`);
      }
    } else {
      fail(`${label}: unsupported sourceType "${rawType ?? "unknown"}" or source "${source}" for skill "${slug}"`);
    }
    if (item.skillPath !== undefined) {
      try {
        assertRelativePath(item.skillPath, `${label}.skills.${slug}.skillPath`);
      } catch (err) {
        fail(err.message);
      }
    }
    if (item.ref !== undefined) {
      if (typeof item.ref !== "string" || !item.ref.trim() || item.ref.trim().startsWith("-") || /[\s\u0000-\u001f]/.test(item.ref.trim())) {
        fail(`${label}: invalid ref for skill "${slug}"`);
      }
    }
    if (item.commit !== undefined) {
      if (typeof item.commit !== "string" || !COMMIT_SHA_RE.test(item.commit.trim())) {
        fail(`${label}: skills.${slug}.commit must be a 40-char git SHA`);
      }
    }
    if (item.computedHash !== undefined) {
      if (typeof item.computedHash !== "string" || !item.computedHash.trim() || /[\s\u0000-\u001f]/.test(item.computedHash.trim())) {
        fail(`${label}: skills.${slug}.computedHash must be a non-empty token`);
      }
    }
    lockedNames.push(slug);
  }
  return lockedNames.sort();
}

function validateBundle(bundleDir, entry) {
  const relDir = path.relative(REPO_ROOT, bundleDir);
  if (!fs.existsSync(bundleDir) || !fs.statSync(bundleDir).isDirectory()) {
    fail(`${relDir}: bundle directory not found`);
    return null;
  }

  checkNoEscapingSymlinks(bundleDir, relDir);

  // Check for forbidden private files inside bundle.
  const walkForbidden = (dir) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (isForbiddenBundleFile(item.name)) {
        fail(`${path.relative(REPO_ROOT, full)}: forbidden private file inside agent bundle`);
      }
      if (item.isDirectory()) walkForbidden(full);
    }
  };
  walkForbidden(bundleDir);

  const manifestPath = path.join(bundleDir, "plugin.json");
  const manifest = readJsonFile(manifestPath, `${relDir}/plugin.json`);
  if (!manifest || !isPlainObject(manifest)) return null;

  if (typeof manifest.$schema !== "string" || !AGENT_PLUGIN_SCHEMAS.has(manifest.$schema)) {
    fail(`${relDir}/plugin.json: unsupported or missing $schema`);
  }
  if (typeof manifest.name !== "string" || !NAME_RE.test(manifest.name)) {
    fail(`${relDir}/plugin.json: invalid "name"`);
  } else if (manifest.name !== entry.name) {
    fail(`${relDir}/plugin.json: "name" (${manifest.name}) does not match marketplace entry "${entry.name}"`);
  }
  if (typeof manifest.version !== "string" || !SEMVER_RE.test(manifest.version)) {
    fail(`${relDir}/plugin.json: invalid semver "version"`);
  } else if (manifest.version !== entry.version) {
    fail(`${relDir}/plugin.json: "version" (${manifest.version}) does not match marketplace entry "${entry.version}"`);
  }
  if (typeof manifest.description !== "string" || !manifest.description.trim()) {
    fail(`${relDir}/plugin.json: "description" must be a non-empty string`);
  }
  if (manifest.extensions !== undefined && !isPlainObject(manifest.extensions)) {
    fail(`${relDir}/plugin.json: "extensions" must be an object`);
  }

  const pineExt = manifest.extensions?.[PINE_EXTENSION_KEY];
  if (!isPlainObject(pineExt)) {
    fail(`${relDir}/plugin.json: missing extensions["${PINE_EXTENSION_KEY}"] object`);
  } else {
    if (!Number.isInteger(pineExt.schemaVersion) || pineExt.schemaVersion < 1) {
      fail(`${relDir}/plugin.json: extensions["${PINE_EXTENSION_KEY}"].schemaVersion must be a positive integer`);
    }
    if (pineExt.template !== undefined) {
      if (typeof pineExt.template !== "string") {
        fail(`${relDir}/plugin.json: extensions["${PINE_EXTENSION_KEY}"].template must be a string`);
      } else {
        try {
          const tplPath = resolveConfined(bundleDir, pineExt.template, `${relDir} template`);
          if (!fs.existsSync(tplPath)) fail(`${relDir}: declared template "${pineExt.template}" does not exist`);
        } catch (err) {
          fail(err.message);
        }
      }
    }
    if (pineExt.workspaceFiles !== undefined) {
      if (!Array.isArray(pineExt.workspaceFiles) || pineExt.workspaceFiles.some((f) => typeof f !== "string")) {
        fail(`${relDir}/plugin.json: workspaceFiles must be an array of relative paths`);
      } else {
        for (const wf of pineExt.workspaceFiles) {
          try {
            const full = resolveConfined(bundleDir, wf, `${relDir} workspaceFiles`);
            if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
              fail(`${relDir}: declared workspaceFile "${wf}" does not exist`);
            }
          } catch (err) {
            fail(err.message);
          }
        }
      }
    }
    if (pineExt.includedFiles !== undefined) {
      if (!Array.isArray(pineExt.includedFiles) || pineExt.includedFiles.some((f) => typeof f !== "string")) {
        fail(`${relDir}/plugin.json: includedFiles must be an array of relative paths`);
      } else {
        for (const inc of pineExt.includedFiles) {
          try {
            const full = resolveConfined(bundleDir, inc, `${relDir} includedFiles`);
            if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
              fail(`${relDir}: declared includedFile "${inc}" does not exist`);
            }
          } catch (err) {
            fail(err.message);
          }
        }
      }
    }
  }

  const referencedEnv = new Set();

  const mcpPath = path.join(bundleDir, "mcp.json");
  if (fs.existsSync(mcpPath)) {
    validateMcpJson(mcpPath, `${relDir}/mcp.json`, referencedEnv);
  }

  const templateRel = typeof pineExt?.template === "string" ? pineExt.template : PINE_TEMPLATE_REL;
  let templatePath = null;
  try {
    templatePath = resolveConfined(bundleDir, templateRel, `${relDir} template`);
  } catch (err) {
    fail(err.message);
  }
  let template = null;
  if (templatePath && fs.existsSync(templatePath)) {
    template = validateTemplate(templatePath, `${relDir}/${templateRel}`, referencedEnv);
  } else {
    fail(`${relDir}: missing ${templateRel}`);
  }

  const skills = [];
  const skillsRoot = path.join(bundleDir, "skills");
  if (fs.existsSync(skillsRoot) && fs.statSync(skillsRoot).isDirectory()) {
    for (const sub of fs.readdirSync(skillsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!sub.isDirectory()) continue;
      if (!NAME_RE.test(sub.name)) {
        fail(`${relDir}/skills/${sub.name}: invalid skill folder name`);
        continue;
      }
      validateSkillDir(path.join(skillsRoot, sub.name), sub.name, `${relDir}/skills/${sub.name}`);
      skills.push(sub.name);
    }
  }

  const lockedSkills = [];
  const lockPath = path.join(bundleDir, "skills-lock.json");
  if (fs.existsSync(lockPath)) {
    lockedSkills.push(...validateSkillsLock(lockPath, `${relDir}/skills-lock.json`));
  }

  return {
    name: manifest.name,
    version: manifest.version,
    skills: [...new Set([...skills, ...lockedSkills])].sort(),
    lockedSkills,
    requiredEnv: Array.isArray(template?.requiredEnv) ? template.requiredEnv : [],
  };
}

function scanRepoForSecrets() {
  let filesScanned = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      const st = fs.lstatSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile()) {
        const buf = fs.readFileSync(full);
        if (isBinaryBuffer(buf)) continue;
        filesScanned++;
        const text = buf.toString("utf8");
        const rel = path.relative(REPO_ROOT, full);
        for (const { name, re } of SECRET_PATTERNS) {
          if (re.test(text)) {
            fail(`${rel}: potential secret detected (${name})`);
          }
        }
      }
    }
  };
  walk(REPO_ROOT);
  return filesScanned;
}

function main() {
  checkNoEscapingSymlinks(REPO_ROOT, "repo");

  const marketplacePath = path.join(REPO_ROOT, "marketplace.json");
  const marketplace = readJsonFile(marketplacePath, "marketplace.json");
  const validatedPlugins = [];

  if (marketplace && isPlainObject(marketplace)) {
    if (typeof marketplace.name !== "string" || !NAME_RE.test(marketplace.name)) {
      fail('marketplace.json: invalid "name"');
    }
    if (!isPlainObject(marketplace.owner) || typeof marketplace.owner.name !== "string" || !marketplace.owner.name.trim()) {
      fail('marketplace.json: "owner.name" must be a non-empty string');
    }
    if (marketplace.owner?.url !== undefined) {
      try {
        const u = new URL(marketplace.owner.url);
        if (u.protocol !== "https:") fail('marketplace.json: "owner.url" must use https');
      } catch {
        fail('marketplace.json: "owner.url" must be a valid URL');
      }
    }
    if (
      !isPlainObject(marketplace.metadata) ||
      typeof marketplace.metadata.description !== "string" ||
      !marketplace.metadata.description.trim() ||
      typeof marketplace.metadata.version !== "string" ||
      !SEMVER_RE.test(marketplace.metadata.version)
    ) {
      fail('marketplace.json: "metadata" must contain non-empty "description" and semver "version"');
    }
    if (!Array.isArray(marketplace.plugins) || marketplace.plugins.length === 0) {
      fail('marketplace.json: "plugins" must be a non-empty array');
    } else {
      const seenNames = new Set();
      const registeredDirs = new Set();

      for (let i = 0; i < marketplace.plugins.length; i++) {
        const entry = marketplace.plugins[i];
        const label = `marketplace.json: plugins[${i}]`;
        if (!isPlainObject(entry)) {
          fail(`${label}: must be an object`);
          continue;
        }
        if (typeof entry.name !== "string" || !NAME_RE.test(entry.name)) {
          fail(`${label}.name: invalid kebab-case identifier`);
        } else if (seenNames.has(entry.name)) {
          fail(`${label}.name: duplicate plugin "${entry.name}"`);
        } else {
          seenNames.add(entry.name);
        }
        if (typeof entry.version !== "string" || !SEMVER_RE.test(entry.version)) {
          fail(`${label}.version: invalid semver string`);
        }
        if (typeof entry.description !== "string" || !entry.description.trim()) {
          fail(`${label}.description: must be a non-empty string`);
        }
        if (
          entry.tags !== undefined &&
          (!Array.isArray(entry.tags) || entry.tags.some((t) => typeof t !== "string" || !t.trim()))
        ) {
          fail(`${label}.tags: must be an array of non-empty strings`);
        }
        if (typeof entry.source !== "string" || !entry.source.trim()) {
          fail(`${label}.source: must be a relative path string`);
          continue;
        }

        let bundleDir;
        try {
          bundleDir = resolveConfined(REPO_ROOT, entry.source, `${label}.source`);
        } catch (err) {
          fail(err.message);
          continue;
        }
        registeredDirs.add(realish(bundleDir));
        const summary = validateBundle(bundleDir, entry);
        if (summary) validatedPlugins.push(summary);
      }

      // Ensure every directory under agents/ is registered in marketplace.json.
      const agentsRoot = path.join(REPO_ROOT, "agents");
      if (fs.existsSync(agentsRoot) && fs.statSync(agentsRoot).isDirectory()) {
        for (const sub of fs.readdirSync(agentsRoot, { withFileTypes: true })) {
          if (!sub.isDirectory()) continue;
          const full = realish(path.join(agentsRoot, sub.name));
          if (!registeredDirs.has(full)) {
            fail(`agents/${sub.name}: directory is not registered in marketplace.json`);
          }
        }
      }
    }
  } else {
    fail("marketplace.json: root must be a JSON object");
  }

  const filesScanned = scanRepoForSecrets();

  if (errors.length > 0) {
    console.error(`Validation failed with ${errors.length} error(s):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(
    `OK: catalog "${marketplace.name}" v${marketplace.metadata.version} (${validatedPlugins.length} agents, ${filesScanned} files scanned, 0 errors)`,
  );
  for (const plugin of validatedPlugins) {
    const skillsLabel = plugin.skills.length ? plugin.skills.join(", ") : "none";
    const lockedLabel = plugin.lockedSkills?.length ? ` [lockedSkills: ${plugin.lockedSkills.join(", ")}]` : "";
    const envLabel = plugin.requiredEnv.length ? plugin.requiredEnv.join(", ") : "none";
    console.log(`  - ${plugin.name}@${plugin.version} [skills: ${skillsLabel}]${lockedLabel} [requiredEnv: ${envLabel}]`);
  }
}

main();
