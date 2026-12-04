import Link from 'next/link';
import { DocsPage } from '@/components/docs-page';
import { textLink } from '@/components/links';
import { docs } from '@/lib/content';
import { pageMetadata } from '@/lib/metadata';

const path = '/getting-started/commands/';
const outline = [['adoption', 'Adoption'], ['verification', 'Verification'], ['claude', 'Claude Code skills']] as const;

export const metadata = pageMetadata({ title: 'CLI commands', description: 'What AX Harness commands do during project adoption and verification.', path });

export default function CommandsPage() {
  return (
    <DocsPage current={path} title="CLI commands" summary="Run these commands in the project that uses AX Harness after linking the CLI from source." sections={outline}>
      <section id="adoption">
        <h2>Adoption</h2>
        <dl>
          <dt><code>ax --help</code></dt><dd>Lists terminal commands. Use <code>ax init --help</code> for command-specific options.</dd>
          <dt><code>ax init [directory]</code></dt><dd>Previews profile selection and proposed files. The current directory is the default. Use <code>--profile</code> followed by a profile ID to select it explicitly.</dd>
          <dt><code>ax init --write</code></dt><dd>Creates proposed missing files, including the declaration, context starters and project Claude skills. Existing files are preserved.</dd>
          <dt><code>ax doctor</code></dt><dd>Reports declarations, local evidence and gate readiness.</dd>
          <dt><code>ax validate</code></dt><dd>Checks the declaration, resolved profile and context references.</dd>
        </dl>
      </section>
      <section id="verification">
        <h2>Verification</h2>
        <dl>
          <dt><code>ax quality</code></dt><dd>Prints gate readiness, command sources, and initial outcomes. Ready gates remain unrun in a preview.</dd>
          <dt><code>ax quality --execute</code></dt><dd>Runs executable declared gates as the human CLI actor. Check each gate’s outcome, the final result and the <code>Recorded:</code> path under <code>.ax/runs/</code>. Manual gates can remain unrun. A dirty-tree run cannot verify the commit it was based on.</dd>
        </dl>
        <p><code>doctor</code>, <code>validate</code> and <code>quality</code> accept a declaration path and default to <code>.ax/project.yaml</code>. See the <a className={textLink} href={docs('README.md')}>repository command reference</a> for the full CLI.</p>
      </section>
      <section id="claude">
        <h2>Claude Code skills</h2>
        <p><code>ax claude-skill</code> previews a global install. <code>ax claude-skill --write</code> installs <code>/ax-init</code> into your Claude Code configuration. Invoke <code>/ax-init</code> inside Claude Code in the project you want to adopt.</p>
        <p><code>ax init --write</code> generates <code>.claude/skills/ax-task/SKILL.md</code>. In Claude Code opened in that project, invoke <code>/ax-task</code> with your task description to follow its plan, develop, verify, review, and handoff procedure. Delivery is a separate step. The <Link className={textLink} href="/getting-started/daily-git/">daily workflow</Link> also gives you plain prompts for other assistants.</p>
      </section>
    </DocsPage>
  );
}
