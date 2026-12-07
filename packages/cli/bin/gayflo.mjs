#!/usr/bin/env node
// The repo is TypeScript run through tsx; register it in-process, then start the CLI.
import { register } from 'tsx/esm/api';
register();
const { main } = await import('../src/main.ts');
process.exitCode = await main(process.argv.slice(2));
