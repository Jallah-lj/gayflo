#!/usr/bin/env node
// The repo is TypeScript run through tsx. This launcher registers tsx in-process (no child process, so stdin/stdout stay
// clean for the MCP protocol) and then starts the real entry point.
import { register } from 'tsx/esm/api';
register();
await import('../src/bin.ts');
