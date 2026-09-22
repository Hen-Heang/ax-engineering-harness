/**
 * How to spell "run this CLI again" in whatever way the reader just ran it.
 *
 * Inside this repository the CLI is normally reached through `npm run ax --`, and
 * telling someone to type `ax` before they have linked it would be advice that does
 * not work. npm sets `npm_lifecycle_event` to the script name it is running, which
 * is the one signal available that does not involve guessing from argv.
 */
export function invocation(env: NodeJS.ProcessEnv = process.env): string {
  return env['npm_lifecycle_event'] === 'ax' ? 'npm run ax --' : 'ax';
}
