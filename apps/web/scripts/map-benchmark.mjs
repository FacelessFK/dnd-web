#!/usr/bin/env node
// ROADMAP M4 renderer benchmark: a 100x100 map with 50 walking, fighting
// tokens, measured in a real Chrome with the GPU enabled, for each renderer.
//
//   node apps/web/scripts/map-benchmark.mjs [--seconds 6] [--out FILE]
//                                           [--uncapped] [--headed]
//                                           [--only LABEL] [--screenshots DIR]
//                                           [--phases pan-48px,close-120px,whole-map]
//                                           [--center X,Y] [--software]
//                                           [--dpr 2]
//
// --uncapped lifts the vsync cap so the numbers show headroom above 60 fps
// rather than flat-lining at the display rate. The GPU Chrome actually used is
// recorded with every result: a number from a software rasteriser describes
// that machine's CPU, not the renderer, and must not be read as a GPU result.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import {
  cleanup,
  corepackCommand,
  createCdpPage,
  delay,
  findBrowserExecutable,
  getFreePort,
  printProcessLogs,
  repoRoot,
  startProcess,
  waitForHttp,
} from './harness-lib.mjs';
import { getOwnedRecord, ownDirectoryAfter } from './harness-process-tree.mjs';

const args = process.argv.slice(2);
const seconds = Number(readFlag('--seconds') ?? '6');
const outFile = readFlag('--out');
const uncapped = args.includes('--uncapped');
const headed = args.includes('--headed');
// Software rasterising, as the smokes and CI run: what a machine without a
// usable GPU gets.
const software = args.includes('--software');
const dpr = Number(readFlag('--dpr') ?? '1');
const width = 1600;
const height = 900;

const runs = [
  { label: 'pixi', query: 'renderer=pixi' },
  { label: 'pixi-fog30', query: 'renderer=pixi&fog=30' },
  { label: 'canvas2d', query: 'renderer=canvas' },
];

const only = readFlag('--only');
const screenshotDir = readFlag('--screenshots');
const phasesFlag = readFlag('--phases');
const centerFlag = readFlag('--center');

function readFlag(name) {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

main().catch(async (error) => {
  console.error('\n[map-benchmark] failed');
  console.error(error instanceof Error ? error.stack : error);
  printProcessLogs();
  await cleanup();
  process.exit(1);
});

async function main() {
  const browserPath = findBrowserExecutable();

  if (!browserPath) {
    throw new Error(
      'No Chrome found. Set RUNTIME_SMOKE_BROWSER=/path/to/chrome.',
    );
  }

  const webPort = await getFreePort();
  const debugPort = await getFreePort();
  const webOrigin = `http://127.0.0.1:${webPort}`;
  const pageUrl = `${webOrigin}/dev/map-benchmark`;

  console.log('[map-benchmark] starting Next');
  startProcess('web', corepackCommand, [
    'pnpm',
    '--filter',
    '@dnd/web',
    'exec',
    'next',
    'dev',
    '-p',
    String(webPort),
    '-H',
    '127.0.0.1',
  ]);
  await waitForHttp(pageUrl, {
    label: '/dev/map-benchmark',
    timeoutMs: 180000,
  });

  const userDataDir = mkdtempSync(resolve(tmpdir(), 'dnd-map-benchmark-'));
  const chrome = startProcess('chrome', browserPath, [
    ...(headed ? [] : ['--headless=new']),
    `--window-size=${width},${height}`,
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    ...(software
      ? ['--disable-gpu']
      : [
          '--ignore-gpu-blocklist',
          '--enable-gpu-rasterization',
          '--use-angle=default',
        ]),
    ...(uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    'about:blank',
  ]);

  ownDirectoryAfter(getOwnedRecord(chrome), userDataDir);
  await waitForHttp(`http://127.0.0.1:${debugPort}/json/version`, {
    label: 'Chrome DevTools',
    timeoutMs: 60000,
  });

  // One tab for every run: a tab left open would keep rendering in the
  // background and steal frames from the next measurement.
  const page = await createCdpPage(debugPort, 'about:blank');

  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    deviceScaleFactor: dpr,
    height,
    mobile: false,
    width,
  });

  const results = [];

  for (const run of runs.filter((entry) => !only || entry.label === only)) {
    console.log(`[map-benchmark] measuring ${run.label}`);
    await page.send('Page.navigate', {
      url: `${pageUrl}?${run.query}&seconds=${seconds}${phasesFlag ? `&phases=${phasesFlag}` : ''}${centerFlag ? `&center=${centerFlag}` : ''}`,
    });
    await delay(1500);

    const deadline = Date.now() + (seconds * 3 + 120) * 1000;
    let result = null;

    while (!result && Date.now() < deadline) {
      await delay(1000);
      // A navigation in progress has no context to evaluate in yet.
      result = await page
        .evaluate('window.__mapBenchmark ?? null')
        .catch(() => null);
    }

    if (!result) {
      throw new Error(`No result for ${run.label} before the deadline.`);
    }

    if (screenshotDir) {
      // The result overlay would cover the map; hide it for the capture.
      await page.evaluate(
        `document.querySelector('[data-map-benchmark-result]')?.remove()`,
      );
      await delay(300);

      const shot = await page.send('Page.captureScreenshot', { format: 'png' });

      mkdirSync(resolve(repoRoot, screenshotDir), { recursive: true });
      writeFileSync(
        resolve(repoRoot, screenshotDir, `${run.label}.png`),
        Buffer.from(shot.data, 'base64'),
      );
    }

    results.push({ label: run.label, ...result });
    console.log(run.label, result.gpu, JSON.stringify(result.phases));
  }

  const report = {
    capturedAt: new Date().toISOString(),
    mode: { dpr, headed, nextMode: 'dev', software, uncapped },
    results,
  };

  if (outFile) {
    writeFileSync(
      resolve(repoRoot, outFile),
      `${JSON.stringify(report, null, 2)}\n`,
    );
    console.log(`[map-benchmark] wrote ${outFile}`);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }

  await cleanup();
}
