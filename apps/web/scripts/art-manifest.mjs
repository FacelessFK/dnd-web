#!/usr/bin/env node
// Writes apps/web/public/assets/map/manifest.json from the art files that are
// actually present, and checks each one against the delivery contract.
//
//   node apps/web/scripts/art-manifest.mjs [--check]
//
// --check validates and reports without writing. The renderer reads only the
// manifest, so a file that is not listed here is never requested - dropping
// art into the folder does nothing until this script has run.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const artRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../public/assets/map',
);
const MIN_EDGE = 128;
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Where a delivered file belongs in the manifest, from its name alone.
 * Returns null for anything that does not follow the naming contract.
 */
export function classifyArtFile(relativePath) {
  const path = relativePath.split('\\').join('/');
  let match = /^tiles\/([a-z_]+?)_top_(\d+)\.(png|webp)$/.exec(path);

  if (match) {
    return { index: Number(match[2]), key: match[1], section: 'tileTops' };
  }

  match = /^tiles\/([a-z_]+?)_(\d+)\.(png|webp)$/.exec(path);

  if (match) {
    return { index: Number(match[2]), key: match[1], section: 'tiles' };
  }

  match = /^props\/([a-z_]+)\.(png|webp)$/.exec(path);

  if (match) {
    return { index: 0, key: match[1], section: 'props' };
  }

  match = /^tokens\/frame_([a-z]+)\.(png|webp)$/.exec(path);

  if (match) {
    return { index: 0, key: match[1], section: 'tokenFrames' };
  }

  return null;
}

/** Width and height from a PNG header, or null if it is not a PNG. */
export function readPngSize(buffer) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  if (
    buffer.length < 24 ||
    signature.some((byte, index) => buffer[index] !== byte) ||
    buffer.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    return null;
  }

  return { height: buffer.readUInt32BE(20), width: buffer.readUInt32BE(16) };
}

/** Problems with one file, as readable sentences; empty when it is fine. */
export function checkArtFile({ bytes, path, size }) {
  const problems = [];

  if (bytes > MAX_BYTES) {
    problems.push(
      `${path}: ${Math.round(bytes / 1024)} KB is over the 2 MB limit`,
    );
  }

  if (path.endsWith('.png') && !size) {
    problems.push(`${path}: not a valid PNG`);
  }

  if (size) {
    if (size.width !== size.height) {
      problems.push(`${path}: ${size.width}x${size.height} is not square`);
    }

    if (Math.min(size.width, size.height) < MIN_EDGE) {
      problems.push(`${path}: smaller than ${MIN_EDGE}px`);
    }
  }

  return problems;
}

/** Builds the manifest from classified files; variants sorted by index. */
export function buildManifest(entries) {
  const manifest = { props: {}, tileTops: {}, tiles: {}, tokenFrames: {} };
  const variants = { tileTops: {}, tiles: {} };

  for (const { path, slot } of entries) {
    if (slot.section === 'tiles' || slot.section === 'tileTops') {
      (variants[slot.section][slot.key] ??= []).push({
        index: slot.index,
        path,
      });
    } else {
      manifest[slot.section][slot.key] = path;
    }
  }

  for (const section of ['tiles', 'tileTops']) {
    for (const [key, list] of Object.entries(variants[section])) {
      manifest[section][key] = list
        .sort((a, b) => a.index - b.index)
        .map((item) => item.path);
    }
  }

  return manifest;
}

function walk(directory) {
  let files = [];

  for (const name of readdirSync(directory)) {
    const full = join(directory, name);

    if (statSync(full).isDirectory()) {
      files = files.concat(walk(full));
    } else {
      files.push(full);
    }
  }

  return files;
}

function main() {
  const checkOnly = process.argv.includes('--check');
  let files = [];

  try {
    files = walk(artRoot);
  } catch {
    console.log(`[art-manifest] no art folder at ${artRoot}; nothing to do.`);
    return;
  }

  const entries = [];
  const problems = [];
  const ignored = [];

  for (const file of files) {
    const path = relative(artRoot, file).split('\\').join('/');

    if (path === 'manifest.json') {
      continue;
    }

    const slot = classifyArtFile(path);

    if (!slot) {
      ignored.push(path);
      continue;
    }

    const buffer = readFileSync(file);
    const fileProblems = checkArtFile({
      bytes: buffer.length,
      path,
      size: readPngSize(buffer),
    });

    if (fileProblems.length > 0) {
      problems.push(...fileProblems);
      continue;
    }

    entries.push({ path, slot });
  }

  for (const path of ignored) {
    console.log(
      `[art-manifest] ignored (name does not match the contract): ${path}`,
    );
  }

  for (const problem of problems) {
    console.log(`[art-manifest] rejected: ${problem}`);
  }

  console.log(`[art-manifest] ${entries.length} file(s) accepted.`);

  if (!checkOnly) {
    writeFileSync(
      join(artRoot, 'manifest.json'),
      `${JSON.stringify(buildManifest(entries), null, 2)}\n`,
    );
    console.log('[art-manifest] wrote manifest.json');
  }

  if (problems.length > 0) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
