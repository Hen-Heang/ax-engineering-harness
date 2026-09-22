/**
 * The CLI's boundary with the process it runs in.
 *
 * Commands write through this rather than calling `console` and `process` directly,
 * so a test can read exactly what a command produced without capturing a child
 * process, and so no command can set an exit code the dispatcher did not agree to.
 */

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

/** Exit codes. These are part of the CLI's contract, so they are named once. */
export const EXIT = {
  /** The command did what was asked. */
  ok: 0,
  /** The command ran and reported a failure: invalid config, a failing gate, a blocker. */
  failure: 1,
  /** The command line itself was wrong: unknown command, unknown flag, too many arguments. */
  usage: 2,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export const processIo: Io = {
  out(line) {
    process.stdout.write(`${line}\n`);
  },
  err(line) {
    process.stderr.write(`${line}\n`);
  },
};

/**
 * Stop a closed pipe from being reported as a crash.
 *
 * `ax policy | head -4` closes stdout as soon as head has what it wants. Without
 * this, the next write raises EPIPE, nothing is listening for it, and Node prints a
 * stack trace over a command that did exactly what was asked. Only EPIPE is
 * swallowed; any other stream failure is still a real error and is left to surface.
 */
export function tolerateClosedPipes(
  streams: readonly NodeJS.WriteStream[] = [process.stdout, process.stderr],
  exit: (code: number) => void = code => process.exit(code),
): void {
  for (const stream of streams) {
    stream.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') throw error;
      exit(EXIT.ok);
    });
  }
}

/** Collects output in memory, for tests and for composing a command's result. */
export function bufferIo(): Io & { stdout(): string; stderr(): string } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    out: line => void outLines.push(line),
    err: line => void errLines.push(line),
    stdout: () => outLines.map(line => `${line}\n`).join(''),
    stderr: () => errLines.map(line => `${line}\n`).join(''),
  };
}
