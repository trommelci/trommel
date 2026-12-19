// The BuildContext of a real run: the static analysis of the snapshot plus what the recorder knows of the checkout.
import { analyzeStatic, readLockfile, type StaticInput } from '../graph/static.ts';
import { nestedProjects } from '../lockfile/nested.ts';
import { Resolver } from '../resolve/resolver.ts';
import type { BuildContext } from './build.ts';

export interface RecordContextInput extends StaticInput {
  /** The repository's top directory, realpathed. */
  readonly root: string;
  readonly snapshot: { readonly commit: string; readonly tree: string };
  /** SHA-256 of the trommel.config.json bytes, or null. */
  readonly configHash: string | null;
  readonly bookkeeping: readonly string[];
  readonly worktreeOid: (path: string) => string | null;
  readonly ignored: (path: string) => boolean;
}

export function recordContext(input: RecordContextInput): BuildContext {
  const analysis = analyzeStatic(input);
  const lockfile = readLockfile(input.vfs);
  // The members come from a resolver built as analyzeStatic builds its own.
  const resolver = new Resolver(input.vfs, lockfile.kind === 'parsed' ? lockfile.lockfile.links?.() : undefined);
  return {
    root: input.root,
    index: input.index,
    lockfile,
    nested: nestedProjects(input.vfs.files(), resolver.workspaces().members),
    bookkeeping: input.bookkeeping,
    worktreeOid: input.worktreeOid,
    ignored: input.ignored,
    analysis,
    vfs: input.vfs,
    aliases: input.aliases ?? [],
    snapshot: input.snapshot,
    config: input.configHash,
  };
}
