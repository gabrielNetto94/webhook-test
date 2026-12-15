import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MAX_RULE_BYTES = 24_000;

const VALID_RULE_TRIGGERS = new Set([
  'always_on',
  'model_decision',
  'glob',
  'manual',
]);

const VALID_AGENT_TOOLS = new Set([
  'read_file',
  'edit_file',
  'write_file',
  'run_command',
  'manage_task',
  'send_message',
  'search_web',
  'ask_question',
  'update_focus',
  'update_steps',
  'invoke_subagent',
  'define_subagent',
  'manage_subagents',
  'schedule',
  'call_mcp_tool',
  'list_resources',
  'read_resource',
]);

const RESERVED_AGENT_NAMES = new Set([
  'self',
  'browser',
  'research',
  'deepagent',
  'review-agent',
  'image-generator',
]);

const results = [];

function pass(name, detail = '') {
  results.push({ ok: true, name, detail });
}

function fail(name, detail) {
  results.push({ ok: false, name, detail });
}

function walkFiles(dir, predicate) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, predicate));
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out.sort();
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;
  const raw = match[1];
  const fields = {};
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const keyMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!keyMatch) continue;
    const [, key, rest] = keyMatch;

    if (rest === '>-' || rest === '|' || rest === '>') {
      const blockLines = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) {
        i++;
        blockLines.push(lines[i].trim());
      }
      fields[key] = blockLines.join(' ').trim();
    } else if (rest === '') {
      const items = [];
      while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) {
        i++;
        items.push(
          lines[i]
            .replace(/^\s*-\s+/, '')
            .trim()
            .replace(/^["']|["']$/g, '')
        );
      }
      fields[key] = items;
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      fields[key] = rest
        .slice(1, -1)
        .split(',')
        .map((v) => v.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      fields[key] = rest.trim().replace(/^["']|["']$/g, '');
    }
  }
  return fields;
}

// 1. Route runtime & dynamic exports
function checkRouteHandlers() {
  const routeFiles = [
    ...walkFiles(path.join(ROOT, 'src/app/api'), (f) =>
      f.endsWith('/route.ts')
    ),
    ...walkFiles(path.join(ROOT, 'src/app/hook'), (f) =>
      f.endsWith('/route.ts')
    ),
  ];

  if (routeFiles.length === 0) {
    fail('Route handlers', 'No route.ts files found under src/app/api or hook');
    return;
  }

  const missing = [];
  for (const file of routeFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    if (!/export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/.test(src)) {
      missing.push(`${rel} (missing dynamic = 'force-dynamic')`);
    }
    if (!/export\s+const\s+runtime\s*=\s*['"]nodejs['"]/.test(src)) {
      missing.push(`${rel} (missing runtime = 'nodejs')`);
    }
  }

  if (missing.length > 0) {
    fail('Route handlers', missing.join('; '));
  } else {
    pass(
      'Route handlers',
      `${routeFiles.length} routes export force-dynamic + nodejs`
    );
  }

  const hookPagesRoute = path.join(ROOT, 'src/pages/api/hook/[...slug].ts');
  const nextConfig = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8');
  if (!fs.existsSync(hookPagesRoute)) {
    fail('Hook Pages API route', 'Missing src/pages/api/hook/[...slug].ts');
  } else {
    const hookSrc = fs.readFileSync(hookPagesRoute, 'utf8');
    const hasNoBodyParser = /bodyParser\s*:\s*false/.test(hookSrc);
    const hasRewrite =
      nextConfig.includes("'/hook/:slug*'") &&
      nextConfig.includes("'/api/hook/:slug*'");
    if (!hasNoBodyParser || !hasRewrite) {
      fail(
        'Hook Pages API route',
        'src/pages/api/hook/[...slug].ts must disable bodyParser and next.config.ts must rewrite /hook/:slug* to /api/hook/:slug*'
      );
    } else {
      pass(
        'Hook Pages API route',
        'bodyParser disabled + /hook/:slug* rewrite configured for QUERY support'
      );
    }
  }
}

// 2. dangerouslySetInnerHTML restricted to src/app/layout.tsx
function checkDangerouslySetInnerHTML() {
  const srcFiles = walkFiles(
    path.join(ROOT, 'src'),
    (f) => f.endsWith('.ts') || f.endsWith('.tsx')
  );
  const violations = [];
  for (const file of srcFiles) {
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, 'utf8');
    if (
      content.includes('dangerouslySetInnerHTML') &&
      rel !== 'src/app/layout.tsx'
    ) {
      violations.push(rel);
    }
  }
  if (violations.length > 0) {
    fail(
      'XSS boundary',
      `dangerouslySetInnerHTML found outside src/app/layout.tsx: ${violations.join(', ')}`
    );
  } else {
    pass('XSS boundary', 'dangerouslySetInnerHTML restricted to layout.tsx');
  }
}

// 3. Critical security & runtime invariants
function checkCoreInvariants() {
  const nextConfig = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8');
  if (
    nextConfig.includes('serverExternalPackages') &&
    nextConfig.includes('@libsql/client') &&
    nextConfig.includes('libsql')
  ) {
    pass('Next.js libSQL externalization', 'serverExternalPackages configured');
  } else {
    fail(
      'Next.js libSQL externalization',
      'next.config.ts must list @libsql/client and libsql in serverExternalPackages'
    );
  }

  const payloadTs = fs.readFileSync(
    path.join(ROOT, 'src/lib/payload.ts'),
    'utf8'
  );
  if (
    payloadTs.includes('SENSITIVE_PLATFORM_HEADERS') &&
    payloadTs.includes('x-vercel-internal-') &&
    payloadTs.includes('sanitizeForwardedHeader')
  ) {
    pass(
      'Header sanitization markers',
      'Vercel token & Forwarded sanitization present'
    );
  } else {
    fail(
      'Header sanitization markers',
      'src/lib/payload.ts is missing required Vercel/Forwarded sanitization logic'
    );
  }

  const validationTs = fs.readFileSync(
    path.join(ROOT, 'src/lib/validation.ts'),
    'utf8'
  );
  if (/MAX_PAYLOAD_BYTES\s*=\s*1_048_576/.test(validationTs)) {
    pass('Payload limit constant', 'MAX_PAYLOAD_BYTES = 1_048_576 (1 MB)');
  } else {
    fail(
      'Payload limit constant',
      'src/lib/validation.ts must define MAX_PAYLOAD_BYTES = 1_048_576'
    );
  }

  const jsonHighlight = fs.readFileSync(
    path.join(ROOT, 'src/components/JsonHighlight.tsx'),
    'utf8'
  );
  if (/depth\s*>=\s*40/.test(jsonHighlight)) {
    pass('JSON recursion guard', 'depth >= 40 cap intact in JsonHighlight.tsx');
  } else {
    fail(
      'JSON recursion guard',
      'src/components/JsonHighlight.tsx is missing recursion depth guard'
    );
  }
}

// 3b. UI anti-AI-slop & focus-visible invariants
function checkUiCraftInvariants() {
  const uiFiles = [
    ...walkFiles(
      path.join(ROOT, 'src/components'),
      (f) => f.endsWith('.ts') || f.endsWith('.tsx')
    ),
    ...walkFiles(
      path.join(ROOT, 'src/app'),
      (f) => f.endsWith('.ts') || f.endsWith('.tsx')
    ),
  ];

  const pingViolations = [];
  const focusViolations = [];

  for (const file of uiFiles) {
    const rel = path.relative(ROOT, file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.includes('animate-ping')) {
        pingViolations.push(`${rel}:${idx + 1}`);
      }
      if (
        /\bfocus:outline-none\b/.test(line) &&
        !line.includes('focus-visible:')
      ) {
        focusViolations.push(`${rel}:${idx + 1}`);
      }
    });
  }

  if (pingViolations.length > 0) {
    fail(
      'UI anti-slop guard (animate-ping)',
      `Found pulsing animate-ping at: ${pingViolations.join(', ')}`
    );
  } else {
    pass('UI anti-slop guard (animate-ping)', 'No animate-ping in UI files');
  }

  if (focusViolations.length > 0) {
    fail(
      'UI keyboard focus guard',
      `Found bare focus:outline-none without focus-visible at: ${focusViolations.join(', ')}`
    );
  } else {
    pass(
      'UI keyboard focus guard',
      'No bare focus:outline-none without focus-visible rings'
    );
  }
}

// 4. Git local artifact hygiene
function checkGitHygiene() {
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    pass('Git hygiene', 'Skipped (no .git directory)');
    return;
  }
  try {
    const tracked = execFileSync('git', ['ls-files'], {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .filter(Boolean);
    const staged = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .filter(Boolean);
    const all = new Set([...tracked, ...staged]);
    const forbidden = [...all].filter(
      (f) =>
        f === '.env' ||
        f === '.env.local' ||
        f.startsWith('data/') ||
        f.endsWith('.db')
    );
    if (forbidden.length > 0) {
      fail(
        'Git hygiene',
        `Forbidden files tracked/staged: ${forbidden.join(', ')}`
      );
    } else {
      pass('Git hygiene', 'No .env.local or data/*.db tracked or staged');
    }
  } catch (err) {
    fail(
      'Git hygiene',
      `Failed to inspect git index: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

// 5. AGENTS.md & .agents/ governance integrity
function checkGovernanceFiles() {
  const agentsMdPath = path.join(ROOT, 'AGENTS.md');
  if (!fs.existsSync(agentsMdPath)) {
    fail('AGENTS.md', 'Missing root AGENTS.md');
  } else {
    const size = fs.statSync(agentsMdPath).size;
    if (size > MAX_RULE_BYTES) {
      fail('AGENTS.md', `Exceeds 24 KB limit (${size} bytes)`);
    } else {
      pass('AGENTS.md', `${size} bytes (< 24 KB cap)`);
    }
  }

  // Rules
  const rulesDir = path.join(ROOT, '.agents/rules');
  if (fs.existsSync(rulesDir)) {
    const ruleFiles = fs
      .readdirSync(rulesDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => path.join(rulesDir, e.name))
      .sort();
    const ruleErrors = [];
    for (const file of ruleFiles) {
      const rel = path.relative(ROOT, file);
      const size = fs.statSync(file).size;
      if (size > MAX_RULE_BYTES) {
        ruleErrors.push(`${rel} exceeds 24 KB (${size} bytes)`);
      }
      const fm = parseFrontmatter(fs.readFileSync(file, 'utf8'));
      if (!fm) {
        ruleErrors.push(`${rel} missing YAML frontmatter`);
        continue;
      }
      if (!VALID_RULE_TRIGGERS.has(String(fm.trigger ?? ''))) {
        ruleErrors.push(`${rel} invalid trigger "${fm.trigger ?? ''}"`);
      }
      if (fm.trigger === 'glob' && !fm.globs && !fm.glob) {
        ruleErrors.push(`${rel} trigger=glob requires globs`);
      }
      if (fm.trigger === 'model_decision' && !fm.description) {
        ruleErrors.push(`${rel} trigger=model_decision requires description`);
      }
    }
    if (ruleErrors.length > 0) {
      fail('.agents/rules', ruleErrors.join('; '));
    } else {
      pass('.agents/rules', `${ruleFiles.length} valid rule files`);
    }
  }

  // Skills
  const skillsDir = path.join(ROOT, '.agents/skills');
  if (fs.existsSync(skillsDir)) {
    const skillDirs = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    const skillErrors = [];
    for (const dirName of skillDirs) {
      const skillFile = path.join(skillsDir, dirName, 'SKILL.md');
      if (!fs.existsSync(skillFile)) {
        skillErrors.push(`.agents/skills/${dirName} missing SKILL.md`);
        continue;
      }
      const fm = parseFrontmatter(fs.readFileSync(skillFile, 'utf8'));
      if (!fm) {
        skillErrors.push(`${dirName}/SKILL.md missing YAML frontmatter`);
        continue;
      }
      if (fm.name !== dirName) {
        skillErrors.push(
          `${dirName}/SKILL.md name "${fm.name ?? ''}" must match folder "${dirName}"`
        );
      }
      if (!fm.description) {
        skillErrors.push(`${dirName}/SKILL.md missing description`);
      }
    }
    if (skillErrors.length > 0) {
      fail('.agents/skills', skillErrors.join('; '));
    } else {
      pass('.agents/skills', `${skillDirs.length} valid skills`);
    }
  }

  // Custom agents
  const agentsDir = path.join(ROOT, '.agents/agents');
  if (fs.existsSync(agentsDir)) {
    const agentFiles = fs
      .readdirSync(agentsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => path.join(agentsDir, e.name))
      .sort();
    const agentErrors = [];
    for (const file of agentFiles) {
      const rel = path.relative(ROOT, file);
      const fm = parseFrontmatter(fs.readFileSync(file, 'utf8'));
      if (!fm) {
        agentErrors.push(`${rel} missing YAML frontmatter`);
        continue;
      }
      if (!fm.name) {
        agentErrors.push(`${rel} missing name`);
      } else if (RESERVED_AGENT_NAMES.has(String(fm.name))) {
        agentErrors.push(`${rel} collides with built-in agent "${fm.name}"`);
      }
      if (!fm.description) {
        agentErrors.push(`${rel} missing description`);
      }
      const tools = Array.isArray(fm.tools) ? fm.tools : [];
      if (tools.length === 0) {
        agentErrors.push(`${rel} must declare explicit tools list`);
      }
      for (const tool of tools) {
        if (!VALID_AGENT_TOOLS.has(tool)) {
          agentErrors.push(`${rel} has unverified tool name "${tool}"`);
        }
      }
      const skills = Array.isArray(fm.skills) ? fm.skills : [];
      for (const skillRef of skills) {
        if (skillRef.startsWith('//')) {
          const target = path.join(ROOT, skillRef.slice(2), 'SKILL.md');
          if (!fs.existsSync(target)) {
            agentErrors.push(`${rel} references missing skill "${skillRef}"`);
          }
        }
      }
    }
    if (agentErrors.length > 0) {
      fail('.agents/agents', agentErrors.join('; '));
    } else {
      pass('.agents/agents', `${agentFiles.length} valid custom agents`);
    }
  }
}

checkRouteHandlers();
checkDangerouslySetInnerHTML();
checkCoreInvariants();
checkUiCraftInvariants();
checkGitHygiene();
checkGovernanceFiles();

let failedCount = 0;
for (const r of results) {
  const tag = r.ok ? '[PASS]' : '[FAIL]';
  console.log(`${tag} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  if (!r.ok) failedCount++;
}

if (failedCount > 0) {
  console.error(`\nInvariant check failed (${failedCount} failure(s)).`);
  process.exit(1);
}

console.log(`\nAll ${results.length} invariant checks passed.`);
