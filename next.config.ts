import { execSync } from 'node:child_process';
import type { NextConfig } from 'next';
import { checkMentorOrigin } from './src/ai/mentorOrigin';
import { RELEASE_BUILD, buildBranchName } from './src/platform/buildChannel';

// Static export. The app is browser-only by design (see AGENTS.md): no server runtime,
// no API routes, everything renders client-side. `out/` is both what Vercel serves and
// what Tauri bundles as `frontendDist`, so the two targets stay byte-identical.

// Which DSEcon Mentor the hosted AI uses (`src/ai/mentorOrigin.ts`): production unless a
// develop build sets NEXT_PUBLIC_MENTOR_ORIGIN. Stop here rather than build an app that
// talks to an address nobody meant, or a release that talks to anything but production.
const mentorOrigin = process.env.NEXT_PUBLIC_MENTOR_ORIGIN?.trim();
if (mentorOrigin) {
  if (RELEASE_BUILD) {
    throw new Error('NEXT_PUBLIC_MENTOR_ORIGIN is set in a release build: a release always uses https://dseconmentor.com. Unset it.');
  }
  const check = checkMentorOrigin(mentorOrigin);
  if (!check.ok) throw new Error(`NEXT_PUBLIC_MENTOR_ORIGIN: ${check.error}`);
  console.warn(`\n  Hosted AI uses the DSEcon Mentor at ${check.origin} (NEXT_PUBLIC_MENTOR_ORIGIN), not production.\n`);
}

// The commit a develop build was made from, for Export for troubleshooting (u-tu9w,
// `src/devReport/snapshot.ts:BUILD_SHA`). Empty when there is no git (a source tarball).
function buildSha(): string {
  try {
    return execSync('git rev-parse --short=10 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return process.env.GITHUB_SHA?.slice(0, 10) ?? '';
  }
}

// The branch the build is made from: a build from `main` hides what is not shipped, like a
// release build (`MAIN_BUILD`, src/platform/buildChannel.ts).
function buildBranch(): string {
  let head: string | undefined;
  try {
    head = execSync('git rev-parse --abbrev-ref HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  } catch {
    head = undefined;
  }
  return buildBranchName(head, process.env.GITHUB_REF_NAME);
}

const branch = buildBranch();

// Encrypted cloud is develop-only (k-0857; u-y26t: 1.0.0 ships without it). Its flag is off in a
// release or `main` build, and here its two entry points are swapped for an empty stub, so none of
// its code is in what teachers install (`src/encryptedCloud/notInThisBuild.ts`).
const CLOUD_STUB = './src/encryptedCloud/notInThisBuild.ts';
const cloudOff = RELEASE_BUILD || branch === 'main';

const nextConfig: NextConfig = {
  output: 'export',
  env: { NEXT_PUBLIC_BUILD_SHA: buildSha(), NEXT_PUBLIC_BUILD_BRANCH: branch },
  ...(cloudOff
    ? {
        turbopack: {
          resolveAlias: {
            '@/encryptedCloud/controller': CLOUD_STUB,
            '@/components/settings/sections/storageSection/StorageWithCloud': CLOUD_STUB,
          },
        },
      }
    : {}),
  // next/image has no optimiser without a server; the app ships its own <img> paths.
  images: { unoptimized: true },
};

export default nextConfig;
