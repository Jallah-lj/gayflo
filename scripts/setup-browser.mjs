#!/usr/bin/env node
/**
 * Prepares a headless Chromium for the end-to-end tests where Playwright's own browser download is unavailable
 * (restricted egress). Idempotent. Prints the env needed by scripts/e2e.mts.
 *
 * This is Chromium only. It is NOT Safari/WebKit and NOT a real iPhone or Android phone (risk R-05):
 * it supports the automated checks and never replaces the device test.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { brotliDecompressSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const { default: chromium } = await import('@sparticuz/chromium');
const exe = await chromium.executablePath();

const libDir = '/tmp/al2023x';
const libs = `${libDir}/lib`;
if (!existsSync(libs)) {
  const pkgDir = new URL('../node_modules/@sparticuz/chromium/', import.meta.url).pathname;
  const tar = `${pkgDir}bin/al2023.tar.br`;
  mkdirSync(libDir, { recursive: true });
  writeFileSync(`${libDir}/al2023.tar`, brotliDecompressSync(readFileSync(tar)));
  execFileSync('tar', ['-xf', `${libDir}/al2023.tar`, '-C', libDir]);
}
console.log(JSON.stringify({ GAYFLO_CHROMIUM: exe, GAYFLO_CHROMIUM_LIBS: libs }));
