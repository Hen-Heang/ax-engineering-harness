#!/usr/bin/env node
import { processIo, tolerateClosedPipes } from './io.js';
import { run } from './run.js';

/**
 * The `ax` executable.
 *
 * Everything this file does is turn a process into arguments and an exit code. The
 * dispatcher it calls is pure enough to test directly, which is why this file has
 * nothing else in it.
 */
tolerateClosedPipes();
process.exitCode = await run(process.argv.slice(2), processIo);
