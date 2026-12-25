#!/usr/bin/env node

/**
 * Extracts per-version release notes from CHANGELOG.md for GitHub Releases.
 * Usage:
 *   node scripts/extract-release-notes.mjs --tag v0.9.7-beta.1 [--changelog CHANGELOG.md] [--out path] [--github-output]
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  const eq = process.argv.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : '';
}

const tag = readArg('--tag');
if (!tag) {
  console.error('Error: --tag <vX.Y.Z[-beta.N]> is required');
  process.exit(1);
}

const changelogPath = path.resolve(readArg('--changelog') || 'CHANGELOG.md');
const outPath = readArg('--out');
const writeGhOutput = process.argv.includes('--github-output');

const version = tag.replace(/^v/i, '');
const majorMinorPatch = version.split('-')[0];
const changelog = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');

const escapedVer = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const headingRegex = new RegExp(`^## \\[${escapedVer}\\][^\\n]*$`, 'm');
const match = headingRegex.exec(changelog);

let sectionBody = '';
if (match) {
  const start = match.index + match[0].length;
  const rest = changelog.slice(start);
  const nextHeading = rest.search(/^## \[|^---\s*$/m);
  sectionBody = (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
  // Strip any local relative screenshot block so we can replace with absolute GitHub raw URLs below
  sectionBody = sectionBody.replace(/\n### Podgląd wizualny[\s\S]*$/m, '').trim();
} else {
  sectionBody = `Wydanie **${tag}** — pełna historia zmian dostępna w [\`CHANGELOG.md\`](https://github.com/ItlumNaimad/Noven/blob/main/CHANGELOG.md).`;
}

// Auto-attach version screenshots if present under docs/screenshots/
const parts = majorMinorPatch.split('.');
const candidates = [
  `v${majorMinorPatch}`,
  parts.length >= 2 ? `v${parts[0]}.${parts[1]}` : '',
].filter(Boolean);

let screenshotBlock = '';
for (const dirName of candidates) {
  const fullDir = path.resolve('docs', 'screenshots', dirName);
  if (!fs.existsSync(fullDir)) continue;
  const pngs = fs.readdirSync(fullDir).filter((f) => f.toLowerCase().endsWith('.png')).sort();
  if (pngs.length === 0) continue;
  const lines = pngs.map((f) => {
    const label = f.replace(/\.png$/i, '').replace(/^\d+-/, '').replace(/-/g, ' ');
    const url = `https://raw.githubusercontent.com/ItlumNaimad/Noven/main/docs/screenshots/${dirName}/${f}`;
    return `- **${label}**\n  ![${label}](${url})`;
  });
  screenshotBlock = `\n\n### 📸 Podgląd wizualny (${dirName})\n${lines.join('\n')}`;
  break;
}

const body = `### ✨ Noven ${tag} — Windows x64

> ⚠️ **Open Beta / SmartScreen:** Instalatory nie posiadają jeszcze płatnego podpisu cyfrowego EV/OV. Jeśli Windows SmartScreen wyświetli ostrzeżenie, kliknij *Więcej informacji → Uruchom mimo to*.

${sectionBody}${screenshotBlock}

---
📜 **Licencja:** \`Noven Non-Commercial Source-Available License v1.0\` (\`LICENSE\`) — wyłącznie użytek niekomercyjny, modyfikacje z podaniem autora (**Damian / ItlumNaimad**), zakaz redystrybucji poza oficjalnym GitHub Releases.
`;

if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, body, 'utf8');
}

if (writeGhOutput && process.env.GITHUB_OUTPUT) {
  const delimiter = `RELEASE_NOTES_${Date.now()}`;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `body<<${delimiter}\n${body}\n${delimiter}\n`, 'utf8');
} else {
  process.stdout.write(body);
}
