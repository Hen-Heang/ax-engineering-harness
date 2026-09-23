import { readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { readManifest, readPackageManifest } from '../manifest/read.js';

/**
 * Noticing which parts of a project exist, from names alone.
 *
 * Adoption asks a person to describe their repository, and the blank page is where
 * most adoptions stop. This module fills in the part a machine can establish safely
 * — that there is an `app/` directory and a `next.config.ts`, that `pom.xml` names a
 * JPA starter, that `.github/workflows/` exists — so the person is left with the
 * part only they can answer.
 *
 * The bounds are the point, and they are deliberately narrow:
 *
 * - Only known names are looked up, at the selected root and at a fixed list of
 *   approved locations beneath it. There is no glob, no walk, and no recursion.
 * - A monorepo keeps its frontend in `apps/web/`, not at the root, so four container
 *   directories — `apps`, `packages`, `services`, `modules` — are listed one level
 *   deep, and a child is searched only if it holds a build manifest of its own. The
 *   number of build roots is capped, nothing below a build root is enumerated, and
 *   the same fixed name list is used in every one of them.
 * - The only files opened are the manifests `manifest/read.ts` already bounds: a
 *   `package.json` parsed for script and dependency *names*, and Maven or Gradle
 *   build files searched as text. No source file is read, and no build file is
 *   evaluated.
 * - Environment files, keys, and credential files are excluded outright, by a guard
 *   that refuses them whatever the signal table says, and every path is resolved and
 *   checked for containment so a symlink cannot report a file belonging to another
 *   repository as though it belonged to this one.
 * - Nothing is executed.
 *
 * What comes back is evidence with the paths that support it, never a conclusion. A
 * `next.config.ts` is evidence of a Next.js layout; it does not establish that Next
 * is installed, that the build works, or what the application is for. An area with
 * no signal is reported as unknown together with what was looked for, because
 * "unknown, and here is where I looked" is a fact, while silence reads as absence.
 */

/** The areas an inventory reports on. Order is presentation order. */
export const INVENTORY_AREAS = [
  'architecture', 'domain', 'frontend', 'backend', 'database', 'testing', 'operations',
] as const;

export type InventoryAreaId = (typeof INVENTORY_AREAS)[number];

/** Build files read as text. Every one is bounded by `MAX_MANIFEST_BYTES`. */
const MANIFEST_FILES = [
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts',
] as const;

type ManifestFile = (typeof MANIFEST_FILES)[number];

type Signal =
  /** A file looked up by exact path. */
  | { kind: 'file'; path: string; means: string }
  /** A directory looked up by exact path. */
  | { kind: 'dir'; path: string; means: string }
  /** A package name looked up in the manifest's declared dependency maps. */
  | { kind: 'dependency'; name: string; means: string }
  /** A script name looked up in the manifest's scripts. */
  | { kind: 'script'; name: string; means: string }
  /** A substring searched for in a build file, which is never evaluated. */
  | { kind: 'manifest'; files: readonly ManifestFile[]; needle: string; means: string }
  /** The workspaces field, whose presence means a monorepo layout. */
  | { kind: 'workspaces'; means: string };

interface AreaSpec {
  id: InventoryAreaId;
  title: string;
  /** What this area covers, so a reader knows what the evidence is evidence of. */
  scope: string;
  /** What discovery cannot answer here, and a person must. */
  asks: readonly string[];
  signals: readonly Signal[];
}

/**
 * Names that are never opened and never reported, whatever the signal table says.
 *
 * This is a guard rather than a comment because the table is data that will be
 * extended. A secret path added to it by mistake is refused here instead of becoming
 * a finding, and the tests check the table against this pattern too.
 */
const SECRET =
  /(^|\/)(\.env(\.[^/]*)?|[^/]*\.(pem|key|p12|pfx|jks|keystore)|id_[dr]sa[^/]*|credentials?[^/]*|secrets?|\.ssh)(\/|$)/i;

/**
 * Approved locations sit at most this many segments below the root.
 *
 * Five is the deepest name in the table — `src/main/resources/db/migration` — plus
 * the two a build root under a container directory adds.
 */
const MAX_DEPTH = 7;

/** Directories listed one level deep to find additional build roots. */
const CONTAINERS = ['apps', 'packages', 'services', 'modules'] as const;

/** A child of a container is searched only if it holds one of these. */
const BUILD_ROOT_MARKERS = ['package.json', 'pom.xml', 'build.gradle', 'build.gradle.kts'] as const;

/**
 * The most build roots searched beyond the project root.
 *
 * A cap rather than a promise to be complete: a repository with thirty packages gets
 * the first few and an inventory that says so, which is better than a command whose
 * cost grows with somebody else's monorepo.
 */
export const MAX_BUILD_ROOTS = 8;

/** The most entries read from one container directory before giving up on it. */
const MAX_CONTAINER_ENTRIES = 64;

/**
 * Whether a signal path may be looked up at all.
 *
 * Absolute paths, traversal, backslashes, and anything the secret pattern matches are
 * refused. The paths in the table are constants, so in practice this holds the line
 * against a future edit rather than against a hostile input.
 */
export function isDiscoverablePath(path: string): boolean {
  if (path.length === 0 || path.length > 128) return false;
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\\')) return false;
  const segments = path.split('/');
  if (segments.length > MAX_DEPTH) return false;
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) return false;
  return !SECRET.test(path);
}

const AREAS: readonly AreaSpec[] = [
  {
    id: 'architecture',
    title: 'Architecture',
    scope: 'How the repository is laid out, and where its documented decisions live.',
    asks: [
      'What the system is, and the one or two decisions that shape everything else.',
      'What each module or layer owns, and what must not change without discussion.',
    ],
    signals: [
      { kind: 'file', path: 'README.md', means: 'a README describes this repository' },
      { kind: 'file', path: 'ARCHITECTURE.md', means: 'an architecture document is checked in' },
      { kind: 'file', path: 'docs/architecture.md', means: 'an architecture document is checked in' },
      { kind: 'dir', path: 'docs', means: 'a documentation directory exists' },
      { kind: 'dir', path: 'apps', means: 'an apps/ directory suggests several deployable units' },
      { kind: 'dir', path: 'packages', means: 'a packages/ directory suggests shared internal libraries' },
      { kind: 'dir', path: 'services', means: 'a services/ directory suggests several services' },
      { kind: 'dir', path: 'modules', means: 'a modules/ directory suggests a modular layout' },
      { kind: 'workspaces', means: 'package.json declares workspaces, so this is a monorepo' },
      { kind: 'file', path: 'pnpm-workspace.yaml', means: 'pnpm workspaces are configured' },
      { kind: 'file', path: 'turbo.json', means: 'Turborepo configuration is present' },
      { kind: 'file', path: 'nx.json', means: 'an Nx workspace is configured' },
      { kind: 'manifest', files: ['pom.xml'], needle: '<modules>', means: 'pom.xml declares a multi-module Maven build' },
      { kind: 'manifest', files: ['settings.gradle', 'settings.gradle.kts'], needle: 'include', means: 'the Gradle settings file includes subprojects' },
    ],
  },
  {
    id: 'domain',
    title: 'Domain',
    scope: 'The business the software serves, and the vocabulary its code uses.',
    asks: [
      'The main entities and what they mean in this business, not in the database.',
      'The rules that are easy to get wrong, and the words an outsider would misread.',
    ],
    signals: [
      { kind: 'dir', path: 'domain', means: 'a domain/ directory exists' },
      { kind: 'dir', path: 'src/domain', means: 'a src/domain/ directory exists' },
      { kind: 'file', path: 'docs/domain.md', means: 'a domain document is checked in' },
      { kind: 'file', path: 'GLOSSARY.md', means: 'a glossary is checked in' },
      { kind: 'file', path: 'docs/glossary.md', means: 'a glossary is checked in' },
    ],
  },
  {
    id: 'frontend',
    title: 'Frontend',
    scope: 'The user interface: its framework, where its views live, and how it is styled.',
    asks: [
      'Which screens matter most, and which components are shared rather than local.',
      'The accessibility and responsive expectations a change has to meet.',
    ],
    signals: [
      { kind: 'dir', path: 'app', means: 'an app/ directory, which a Next.js App Router project uses for routes' },
      { kind: 'dir', path: 'src/app', means: 'a src/app/ directory, which a Next.js App Router project uses for routes' },
      { kind: 'dir', path: 'pages', means: 'a pages/ directory, which a Next.js Pages Router project uses for routes' },
      { kind: 'dir', path: 'components', means: 'a components/ directory exists' },
      { kind: 'dir', path: 'src/components', means: 'a src/components/ directory exists' },
      { kind: 'dir', path: 'public', means: 'a public/ directory holds static assets' },
      { kind: 'dir', path: 'src/main/resources/templates', means: 'server-rendered templates live in src/main/resources/templates' },
      { kind: 'dir', path: 'src/main/resources/static', means: 'static web assets live in src/main/resources/static' },
      { kind: 'file', path: 'next.config.ts', means: 'Next.js configuration is present' },
      { kind: 'file', path: 'next.config.mjs', means: 'Next.js configuration is present' },
      { kind: 'file', path: 'next.config.js', means: 'Next.js configuration is present' },
      { kind: 'file', path: 'vite.config.ts', means: 'Vite configuration is present' },
      { kind: 'file', path: 'angular.json', means: 'an Angular workspace is configured' },
      { kind: 'file', path: 'svelte.config.js', means: 'Svelte configuration is present' },
      { kind: 'file', path: 'tailwind.config.ts', means: 'Tailwind configuration is present' },
      { kind: 'file', path: 'tailwind.config.js', means: 'Tailwind configuration is present' },
      { kind: 'dependency', name: 'next', means: 'next is declared as a dependency' },
      { kind: 'dependency', name: 'react', means: 'react is declared as a dependency' },
      { kind: 'dependency', name: 'vue', means: 'vue is declared as a dependency' },
      { kind: 'dependency', name: '@angular/core', means: '@angular/core is declared as a dependency' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'thymeleaf', means: 'the build file names Thymeleaf, so views are rendered on the server' },
    ],
  },
  {
    id: 'backend',
    title: 'Backend and API',
    scope: 'Server-side code and the interface it exposes.',
    asks: [
      'Which endpoints or services matter, and which are public rather than internal.',
      'Where authentication and authorization are decided.',
    ],
    signals: [
      { kind: 'dir', path: 'src/main/java', means: 'Java sources live in src/main/java' },
      { kind: 'dir', path: 'src/main/kotlin', means: 'Kotlin sources live in src/main/kotlin' },
      { kind: 'dir', path: 'app/api', means: 'an app/api/ directory holds route handlers' },
      { kind: 'dir', path: 'src/app/api', means: 'a src/app/api/ directory holds route handlers' },
      { kind: 'dir', path: 'api', means: 'an api/ directory exists' },
      { kind: 'dir', path: 'server', means: 'a server/ directory exists' },
      { kind: 'file', path: 'src/main/resources/application.yml', means: 'Spring configuration is present' },
      { kind: 'file', path: 'src/main/resources/application.yaml', means: 'Spring configuration is present' },
      { kind: 'file', path: 'src/main/resources/application.properties', means: 'Spring configuration is present' },
      { kind: 'file', path: 'openapi.yaml', means: 'an OpenAPI description is checked in' },
      { kind: 'file', path: 'openapi.json', means: 'an OpenAPI description is checked in' },
      { kind: 'file', path: 'docs/openapi.yaml', means: 'an OpenAPI description is checked in' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'spring-boot-starter-web', means: 'the build file names spring-boot-starter-web' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'spring-boot-starter-webflux', means: 'the build file names spring-boot-starter-webflux' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'spring-boot-starter-security', means: 'the build file names spring-boot-starter-security, so this project makes authorization decisions' },
      { kind: 'dependency', name: 'express', means: 'express is declared as a dependency' },
      { kind: 'dependency', name: 'fastify', means: 'fastify is declared as a dependency' },
      { kind: 'dependency', name: '@nestjs/core', means: '@nestjs/core is declared as a dependency' },
      { kind: 'dependency', name: 'hono', means: 'hono is declared as a dependency' },
    ],
  },
  {
    id: 'database',
    title: 'Database',
    scope: 'Persistent data: the engine, the schema, and how it changes.',
    asks: [
      'Which tables matter most, and the relationships between them.',
      'Anything destructive, irreversible, or expensive to get wrong.',
    ],
    signals: [
      { kind: 'dir', path: 'src/main/resources/db/migration', means: 'Flyway migrations live in src/main/resources/db/migration' },
      { kind: 'dir', path: 'src/main/resources/db/changelog', means: 'Liquibase changelogs live in src/main/resources/db/changelog' },
      { kind: 'dir', path: 'migrations', means: 'a migrations/ directory exists' },
      { kind: 'dir', path: 'db/migration', means: 'a db/migration/ directory exists' },
      { kind: 'dir', path: 'prisma', means: 'a prisma/ directory exists' },
      { kind: 'file', path: 'prisma/schema.prisma', means: 'a Prisma schema is checked in' },
      { kind: 'file', path: 'drizzle.config.ts', means: 'Drizzle configuration is present' },
      { kind: 'file', path: 'src/main/resources/schema.sql', means: 'a schema.sql is loaded at startup' },
      { kind: 'file', path: 'src/main/resources/data.sql', means: 'a data.sql is loaded at startup' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'spring-boot-starter-data-jpa', means: 'the build file names spring-boot-starter-data-jpa' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'mybatis', means: 'the build file names MyBatis' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'flyway', means: 'the build file names Flyway' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'liquibase', means: 'the build file names Liquibase' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'postgresql', means: 'the build file names a PostgreSQL driver' },
      { kind: 'dependency', name: 'prisma', means: 'prisma is declared as a dependency' },
      { kind: 'dependency', name: 'drizzle-orm', means: 'drizzle-orm is declared as a dependency' },
      { kind: 'dependency', name: 'typeorm', means: 'typeorm is declared as a dependency' },
      { kind: 'dependency', name: 'pg', means: 'pg, a PostgreSQL driver, is declared as a dependency' },
      { kind: 'dependency', name: 'mongoose', means: 'mongoose is declared as a dependency' },
    ],
  },
  {
    id: 'testing',
    title: 'Tests and quality',
    scope: 'What this project checks about itself, and where those checks live.',
    asks: [
      'Which suites must pass before a change is proposed, and which need a database or a service.',
      'What is deliberately not covered, so nobody reads a green run as more than it is.',
    ],
    signals: [
      { kind: 'dir', path: 'src/test', means: 'tests live in src/test' },
      { kind: 'dir', path: 'src/integrationTest', means: 'a Gradle integrationTest source set exists' },
      { kind: 'dir', path: 'tests', means: 'a tests/ directory exists' },
      { kind: 'dir', path: 'test', means: 'a test/ directory exists' },
      { kind: 'dir', path: 'e2e', means: 'an e2e/ directory exists' },
      { kind: 'dir', path: 'cypress', means: 'a cypress/ directory exists' },
      { kind: 'file', path: 'playwright.config.ts', means: 'Playwright configuration is present' },
      { kind: 'file', path: 'vitest.config.ts', means: 'Vitest configuration is present' },
      { kind: 'file', path: 'jest.config.js', means: 'Jest configuration is present' },
      { kind: 'file', path: 'jest.config.ts', means: 'Jest configuration is present' },
      { kind: 'script', name: 'test', means: 'package.json declares a "test" script' },
      { kind: 'script', name: 'lint', means: 'package.json declares a "lint" script' },
      { kind: 'script', name: 'typecheck', means: 'package.json declares a "typecheck" script' },
      { kind: 'script', name: 'e2e', means: 'package.json declares an "e2e" script' },
      { kind: 'script', name: 'test:e2e', means: 'package.json declares a "test:e2e" script' },
      { kind: 'manifest', files: ['pom.xml'], needle: 'maven-failsafe-plugin', means: 'pom.xml configures maven-failsafe-plugin, which runs integration tests' },
      { kind: 'manifest', files: ['pom.xml'], needle: 'maven-surefire-plugin', means: 'pom.xml configures maven-surefire-plugin, which runs unit tests' },
      { kind: 'manifest', files: ['pom.xml', 'build.gradle', 'build.gradle.kts'], needle: 'testcontainers', means: 'the build file names Testcontainers, so some tests need Docker' },
    ],
  },
  {
    id: 'operations',
    title: 'Deployment and operations',
    scope: 'How this project is built, shipped, and run outside a developer machine.',
    asks: [
      'Which environments exist, and which steps a person rather than a pipeline performs.',
      'Where configuration and credentials come from at run time. Name the mechanism, never a value.',
    ],
    signals: [
      { kind: 'file', path: 'Dockerfile', means: 'a Dockerfile builds a container image' },
      { kind: 'file', path: 'docker-compose.yml', means: 'a Compose file describes local services' },
      { kind: 'file', path: 'docker-compose.yaml', means: 'a Compose file describes local services' },
      { kind: 'file', path: 'compose.yaml', means: 'a Compose file describes local services' },
      { kind: 'dir', path: '.github/workflows', means: 'GitHub Actions workflows are configured' },
      { kind: 'file', path: '.gitlab-ci.yml', means: 'GitLab CI is configured' },
      { kind: 'file', path: 'Jenkinsfile', means: 'a Jenkins pipeline is checked in' },
      { kind: 'dir', path: 'k8s', means: 'a k8s/ directory holds Kubernetes manifests' },
      { kind: 'dir', path: 'helm', means: 'a helm/ directory holds charts' },
      { kind: 'dir', path: 'terraform', means: 'a terraform/ directory holds infrastructure definitions' },
      { kind: 'dir', path: 'infra', means: 'an infra/ directory exists' },
      { kind: 'dir', path: 'deploy', means: 'a deploy/ directory exists' },
      { kind: 'file', path: 'vercel.json', means: 'Vercel project configuration is present' },
      { kind: 'dir', path: '.vercel', means: 'a .vercel/ directory shows this checkout was linked to a Vercel project' },
      { kind: 'file', path: 'fly.toml', means: 'Fly.io configuration is present' },
      { kind: 'file', path: 'railway.json', means: 'Railway configuration is present' },
      { kind: 'file', path: 'railway.toml', means: 'Railway configuration is present' },
      { kind: 'file', path: 'render.yaml', means: 'a Render blueprint is present' },
      { kind: 'file', path: 'netlify.toml', means: 'Netlify configuration is present' },
      { kind: 'file', path: 'Procfile', means: 'a Procfile declares process types' },
      { kind: 'file', path: 'Makefile', means: 'a Makefile holds project commands' },
      { kind: 'script', name: 'start', means: 'package.json declares a "start" script' },
    ],
  },
];

/** One observation, with the paths a person can open to check it. */
export interface InventoryFinding {
  summary: string;
  /** Project-relative paths supporting the observation, using forward slashes. */
  paths: string[];
}

export type InventoryStatus = 'found' | 'unknown';

export interface InventoryArea {
  id: InventoryAreaId;
  title: string;
  scope: string;
  status: InventoryStatus;
  findings: InventoryFinding[];
  /** Everything looked for, so an `unknown` can be judged rather than trusted. */
  looked: string[];
  /** What discovery cannot establish here, phrased as questions for a person. */
  asks: string[];
}

export interface ProjectInventory {
  root: string;
  /**
   * The build roots searched, relative to the project root. `.` is the root itself,
   * and the rest are children of a container directory that hold a build manifest.
   */
  scopes: string[];
  /** True when a container held more build roots than the cap allowed. */
  truncated: boolean;
  areas: InventoryArea[];
  /** Explicit statements of what discovery did not do. */
  bounds: string[];
}

/** What discovery deliberately does not do. Reported so findings cannot be over-read. */
export const INVENTORY_BOUNDS: readonly string[] = [
  'Only known manifest and configuration names were checked, at the build roots listed above.',
  `Beyond the project root, apps/, packages/, services/ and modules/ were listed one level deep, and a child was searched only if it holds a build manifest. At most ${MAX_BUILD_ROOTS} such build roots are searched, and nothing below one is enumerated.`,
  'No directory was scanned recursively, and no source file was read.',
  'The only files opened were package.json, read for script and dependency names, and Maven or Gradle build files, searched as text and never evaluated.',
  'Environment files, keys, and credential files were excluded from discovery entirely.',
  'Every path was resolved and checked for containment, so an entry a symlink points at outside this repository was treated as absent rather than reported.',
  'No project command, build, test, or migration was run.',
  'Findings are evidence of layout. They do not establish that a framework is installed, that a build succeeds, or what the software is for.',
];

/**
 * Whether a project-relative path names an entry of the wanted kind *inside* the
 * project root.
 *
 * `isDiscoverablePath` refuses traversal and absolute paths, but a symlink defeats a
 * textual check: `app -> /home/someone/other-project` passes it and then resolves
 * somewhere else entirely. A path that escaped this way would be printed by the
 * doctor and written into a generated context document as though it belonged to this
 * repository. So the target is resolved and checked for containment, which is the
 * same guarantee `core/context/resolve.ts` gives a declared context reference, and
 * an entry resolving outside is treated as absent rather than reported.
 */
async function contains(
  realRoot: string | null,
  root: string,
  path: string,
  wanted: 'file' | 'dir',
): Promise<boolean> {
  try {
    const target = await realpath(join(root, path));
    if (realRoot !== null) {
      const offset = relative(realRoot, target);
      if (offset === '..' || offset.startsWith(`..${sep}`) || isAbsolute(offset)) return false;
    }
    const found = await stat(target);
    return wanted === 'file' ? found.isFile() : found.isDirectory();
  } catch {
    return false;
  }
}

/** How a signal is named in the `looked` list, whether or not it was found. */
function described(signal: Signal): string {
  switch (signal.kind) {
    case 'file': return signal.path;
    case 'dir': return `${signal.path}/`;
    case 'dependency': return `${signal.name} (dependency)`;
    case 'script': return `"${signal.name}" script`;
    case 'manifest': return `${signal.needle} in ${signal.files.join(' or ')}`;
    case 'workspaces': return 'workspaces in package.json';
  }
}

interface Sources {
  scripts: Record<string, unknown>;
  dependencies: Set<string>;
  workspaces: boolean;
  manifests: Map<ManifestFile, string>;
}

/**
 * Reads every bounded file the signal table can consult in one build root, once.
 *
 * Gathering them up front keeps the number of reads a property of the table rather
 * than of how often a needle happens to be looked for. Each manifest is checked for
 * containment before it is opened, so a symlinked `package.json` cannot make this
 * read a file belonging to another repository.
 */
async function sources(realRoot: string | null, root: string, scope: string): Promise<Sources> {
  const packagePath = within(scope, 'package.json');
  const parsed = await contains(realRoot, root, packagePath, 'file')
    ? await readPackageManifest(join(root, packagePath))
    : null;

  const manifests = new Map<ManifestFile, string>();
  for (const file of MANIFEST_FILES) {
    const path = within(scope, file);
    if (!(await contains(realRoot, root, path, 'file'))) continue;
    const text = await readManifest(join(root, path));
    if (text !== null) manifests.set(file, text.toLowerCase());
  }
  return {
    scripts: parsed?.scripts ?? {},
    dependencies: parsed?.dependencies ?? new Set<string>(),
    workspaces: parsed?.workspaces ?? false,
    manifests,
  };
}

/**
 * The build roots to search: the project root, then children of a container
 * directory that hold a build manifest of their own.
 *
 * Requiring a manifest is what keeps this from becoming a walk. A child without one
 * is not a build root, so it is not searched and nothing inside it is listed.
 */
async function buildRoots(
  realRoot: string | null,
  root: string,
): Promise<{ scopes: string[]; truncated: boolean }> {
  const scopes: string[] = [];
  let truncated = false;

  for (const container of CONTAINERS) {
    let entries;
    try {
      entries = await readdir(join(root, container), { withFileTypes: true });
    } catch {
      continue;
    }
    /*
     * Sorted before it is capped, not after.
     *
     * `readdir` order is the filesystem's, so capping first would make *which*
     * children are considered depend on how a directory happens to be laid out —
     * and a build root dropped that way would never reach the check below, leaving
     * an area reported as unknown with nothing saying that the search was cut
     * short. Sorting first makes the cap deterministic, and a cap that bites is
     * recorded either way.
     */
    const directories = entries
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .sort();
    if (directories.length > MAX_CONTAINER_ENTRIES) truncated = true;
    const children = directories.slice(0, MAX_CONTAINER_ENTRIES);

    for (const child of children) {
      const scope = `${container}/${child}`;
      if (!isDiscoverablePath(scope)) continue;
      const markers = await Promise.all(
        BUILD_ROOT_MARKERS.map(marker => contains(realRoot, root, `${scope}/${marker}`, 'file')),
      );
      if (!markers.some(Boolean)) continue;
      if (scopes.length >= MAX_BUILD_ROOTS) {
        truncated = true;
        return { scopes, truncated };
      }
      scopes.push(scope);
    }
  }

  return { scopes, truncated };
}

/** Joins a build root and a signal path into the project-relative path to report. */
function within(scope: string, path: string): string {
  return scope === '' ? path : `${scope}/${path}`;
}

/**
 * Inventories one project root.
 *
 * Every area is reported, including the ones nothing was found for: an area left out
 * would read as absent, and absence is exactly what bounded discovery cannot
 * establish. Findings are merged by what they say, so the same observation made in
 * three build roots is one line carrying three paths rather than three lines.
 */
export async function discoverInventory(root: string): Promise<ProjectInventory> {
  /*
   * Resolved once. Every lookup below is checked against it, so nothing a symlink
   * points at outside this repository can be reported as part of it. A root that
   * cannot be resolved leaves the containment check unenforceable, and the lookups
   * then simply fail against a directory that is not there.
   */
  const realRoot = await realpath(root).catch(() => null);

  const { scopes: extra, truncated } = await buildRoots(realRoot, root);
  const scopes = ['', ...extra];
  const read = new Map<string, Sources>();
  for (const scope of scopes) read.set(scope, await sources(realRoot, root, scope));

  const areas: InventoryArea[] = [];

  for (const spec of AREAS) {
    // Insertion-ordered, so findings come back in the table's order rather than in
    // whichever build root happened to be searched first.
    const merged = new Map<string, string[]>();
    const looked: string[] = [];
    const record = (summary: string, path: string) => {
      const paths = merged.get(summary);
      if (paths) {
        if (!paths.includes(path)) paths.push(path);
      } else {
        merged.set(summary, [path]);
      }
    };

    for (const signal of spec.signals) {
      if ((signal.kind === 'file' || signal.kind === 'dir') && !isDiscoverablePath(signal.path)) {
        // A path the guard refuses is neither looked for nor listed, so a mistaken
        // table entry can never become a finding.
        continue;
      }
      looked.push(described(signal));

      for (const scope of scopes) {
        const here = read.get(scope);
        if (!here) continue;

        if (signal.kind === 'file' || signal.kind === 'dir') {
          const path = within(scope, signal.path);
          if (!isDiscoverablePath(path)) continue;
          if (await contains(realRoot, root, path, signal.kind)) {
            record(signal.means, signal.kind === 'dir' ? `${path}/` : path);
          }
        } else if (signal.kind === 'dependency') {
          if (here.dependencies.has(signal.name)) record(signal.means, within(scope, 'package.json'));
        } else if (signal.kind === 'script') {
          if (typeof here.scripts[signal.name] === 'string') {
            record(signal.means, within(scope, 'package.json'));
          }
        } else if (signal.kind === 'workspaces') {
          if (here.workspaces) record(signal.means, within(scope, 'package.json'));
        } else {
          // A needle is matched case-insensitively against the first build file that
          // has it, so `spring-boot-starter-web` is found in a pom and in either
          // Gradle form without the table repeating itself.
          const needle = signal.needle.toLowerCase();
          const hit = signal.files.find(file => here.manifests.get(file)?.includes(needle));
          if (hit) record(signal.means, within(scope, hit));
        }
      }
    }

    const findings = [...merged].map(([summary, paths]) => ({ summary, paths }));
    areas.push({
      id: spec.id,
      title: spec.title,
      scope: spec.scope,
      status: findings.length > 0 ? 'found' : 'unknown',
      findings,
      looked,
      asks: [...spec.asks],
    });
  }

  return {
    root,
    scopes: scopes.map(scope => (scope === '' ? '.' : scope)),
    truncated,
    areas,
    bounds: [...INVENTORY_BOUNDS],
  };
}

/** Every path the signal table can look up, so tests can check the table itself. */
export const DISCOVERABLE_PATHS: readonly string[] = AREAS.flatMap(
  area => area.signals.flatMap(signal =>
    signal.kind === 'file' || signal.kind === 'dir' ? [signal.path] : []),
);
