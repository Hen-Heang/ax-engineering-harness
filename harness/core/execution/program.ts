import { spawn } from 'node:child_process';
import { resolveExecutable } from './executable.js';

/**
 * Starting a known program with an argument vector this harness built.
 *
 * The quality runner takes a declared command *string* because that is what a
 * project declares. Delivery is different: a commit message contains spaces, quotes
 * and newlines, and a branch name is data rather than syntax, so the only safe shape
 * is an argument vector handed to the operating system unchanged. Nothing here ever
 * sees a string it would split, and there is no path through this module to a shell.
 *
 * Only a fixed set of program names may be started, because each caller builds its
 * arguments from an allowlist of operations and a program name from anywhere else
 * would be an escape from that allowlist. A Windows batch launcher is refused rather
 * than routed through cmd.exe: `git` and `gh` both ship real executables, and a
 * shim that needs an interpreter is a configuration this boundary will not reason
 * about.
 *
 * The name is resolved against PATH alone. Windows would otherwise match a file in
 * the working directory first, which is the rule a declared `mvnw.cmd` relies on and
 * exactly the wrong one here: the working directory is a repository AX was pointed
 * at, and a `git.exe` committed to it would take over every delivery command while
 * the argument allowlist above went on constraining arguments to a different program.
 */

export type ProgramName = 'git' | 'gh';

const PROGRAMS: readonly ProgramName[] = ['git', 'gh'];

export type ProgramStatus =
  /** Exited 0. */
  | 'succeeded'
  /** Exited non-zero. */
  | 'failed'
  | 'timed-out'
  /** The program could not be started at all. */
  | 'unavailable';

export interface ProgramResult {
  status: ProgramStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  outputTruncated: boolean;
  /** Stable category only. OS messages can contain private paths. */
  errorCode?: string;
}

export interface ProgramOptions {
  cwd: string;
  timeoutSeconds: number;
  /** Written to the child's stdin and then closed. Absent means stdin is closed. */
  stdin?: string;
  /** Added to the inherited environment. Never logged or recorded. */
  env?: NodeJS.ProcessEnv;
  maxOutputBytes?: number;
  platform?: NodeJS.Platform;
}

/** A process launcher, replaceable in tests. */
export type ProgramRunner = (
  program: ProgramName,
  args: readonly string[],
  options: ProgramOptions,
) => Promise<ProgramResult>;

const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const WINDOWS_BATCH = /\.(cmd|bat)$/i;

function unavailable(errorCode: string): ProgramResult {
  return { status: 'unavailable', exitCode: null, stdout: '', stderr: '', outputTruncated: false, errorCode };
}

/** Starts one allowlisted program with an exact argument vector, never through a shell. */
export const runProgram: ProgramRunner = async (program, args, options) => {
  if (!PROGRAMS.includes(program)) return unavailable('program-not-allowed');
  if (args.some(argument => typeof argument !== 'string' || argument.includes('\u0000'))) {
    return unavailable('invalid-argument');
  }
  if (!Number.isFinite(options.timeoutSeconds) || options.timeoutSeconds <= 0) {
    throw new RangeError('timeoutSeconds must be greater than zero.');
  }

  const env = { ...process.env, ...options.env };
  const platform = options.platform ?? process.platform;
  // `searchCwd: false`: a repository is data, so a `git.exe` inside one is never the
  // git this boundary means. Only PATH decides which file an allowlisted name is.
  const file = await resolveExecutable(program, { cwd: options.cwd, env, platform, searchCwd: false });
  if (file === null) return unavailable('ENOENT');
  if (platform === 'win32' && WINDOWS_BATCH.test(file)) return unavailable('shell-required');

  const limit = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

  return new Promise(resolve => {
    const chunks = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
    let retained = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    let child;
    try {
      child = spawn(file, [...args], {
        cwd: options.cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      const code = error instanceof Error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'spawn-error';
      resolve(unavailable(code));
      return;
    }

    const collect = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
      const room = Math.max(limit - retained, 0);
      if (chunk.length > room) truncated = true;
      const kept = chunk.subarray(0, room);
      retained += kept.length;
      if (kept.length > 0) chunks[stream].push(kept);
    };
    child.stdout.on('data', collect('stdout'));
    child.stderr.on('data', collect('stderr'));

    const finish = (result: Omit<ProgramResult, 'stdout' | 'stderr' | 'outputTruncated'>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ...result,
        stdout: Buffer.concat(chunks.stdout).toString('utf8'),
        stderr: Buffer.concat(chunks.stderr).toString('utf8'),
        outputTruncated: truncated,
      });
    };

    /*
     * A timeout settles the call itself rather than waiting to be told.
     *
     * `close` arrives only once the child has exited *and* the stdio pipes are
     * closed, and neither is guaranteed: a child can ignore SIGTERM, and a grandchild
     * that inherited the pipes — a credential helper, typically — keeps them open
     * after its parent is gone. Resolving on `close` alone therefore turns a timeout
     * into a hang, which is the failure the timeout exists to prevent, and the worst
     * case is a push that already happened reporting nothing at all. SIGKILL follows
     * as a courtesy to the process table; the result no longer depends on it.
     */
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
      finish({ status: 'timed-out', exitCode: null });
    }, options.timeoutSeconds * 1000);

    child.once('error', error => {
      const code = 'code' in error && typeof error.code === 'string' ? error.code : 'spawn-error';
      finish({ status: 'unavailable', exitCode: null, errorCode: code });
    });
    child.once('close', code => {
      if (timedOut) finish({ status: 'timed-out', exitCode: code });
      else finish({ status: code === 0 ? 'succeeded' : 'failed', exitCode: code });
    });

    // An EPIPE here means the child exited without reading; `close` reports that.
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.stdin ?? '');
  });
};
