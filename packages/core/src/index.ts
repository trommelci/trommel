export { canonicalJson, canonicalJsonPretty } from './canonical-json.ts';
export { DEFAULT_TRACKED, envHash, environment, hashEnvironment } from './environment.ts';
export { merkleDiff, naiveDiff, TreeIndex, type DiffStats, type EntryState, type FileChange, type Snapshot, type TreeDelta } from './git/diff.ts';
export { CatFileParser, type CatFileRecord } from './git/cat-file.ts';
export { lsTree, readBlobs, readObjectFormat, repoRoot, type ObjectFormat } from './git/git.ts';
export { LsTreeParser, objectTypeOf, parseLsTree, type LsTreeEntry, type ObjectType } from './git/ls-tree.ts';
export { GitVfs } from './git/vfs.ts';
export { isStylesheet, scanStylesheet, styleDialectOf, type StyleDialect, type StyleRecord, type StyleRuleKind, type StyleScan } from './lex/css.ts';
export { dialectOf, lexImports, lexImportsFromBytes, type Dialect, type DiagnosticCode, type ImportKind, type ImportRecord, type LexDiagnostic, type LexResult } from './lex/ts.ts';
export { DECLARED, DYNAMIC, forwardReach, forwardTree, Graph, GraphBuilder, reverseReach, STATIC, whyPath, type Reach } from './graph/graph.ts';
export { escapeGlob, globToRegExp, matchGlobs } from './resolve/glob.ts';
export { parseJsonc } from './resolve/jsonc.ts';
export { dirname, exportsTargets, globKey, joinPath, MemoryVfs, Resolver, type EntryKind, type GlobEvidence, type Hub, type PathEvidence, type Resolution, type ResolutionKind, type ResolveRequest, type Vfs } from './resolve/resolver.ts';
export { parsePnpmWorkspace } from './resolve/yaml.ts';
export { detectLockfile, LOCKFILE_PATHS, NpmLockfile, npmLockfile, parseNpmLockfile, type DetectedLockfile, type LockedPackage, type Unparseable } from './lockfile/npm.ts';
export { analyzeStatic, buildStaticMap, CLEARABLE, ENGINE, fileHash, globHash, hubHash, isHub, isLexed, isModule, listingHash, MAP_VERSION, PairResolver, readLockfile, sha256, type CauseKind, type DeclaredRule, type LockfileState, type MapLockfile, type PairResolution, type StaticAnalysis, type StaticInput, type TrommelMap } from './graph/static.ts';
export { aliasRecords, type RunnerAlias } from './graph/alias.ts';
export { MapError, mapGraph, mapIndex } from './graph/map.ts';
export { CONFIG_PATH, runAll, selectStatic, type Escalation, type HeadState, type PlanRules, type Selection } from './select/plan.ts';
export { explainTest, type ExplainContext, type Explanation, type SeedPath, type Target, type Verdict } from './select/explain.ts';
export { SmapEncodeError } from './smap/bytes.ts';
export { decodeContainer, encodeContainer, FORMAT, layerAddress, SNAPSHOT_LAYER, STATIC_LAYER, type Container, type Section } from './smap/container.ts';
export { decodeSmap, encodeSmap, type Smap } from './smap/smap.ts';
export { parseYamlSubset, YamlError } from './lockfile/yaml.ts';
export { parsePnpmLockfile } from './lockfile/pnpm.ts';
export { parseYarnBerryLockfile } from './lockfile/yarn-berry.ts';
export { parseYarnClassicLockfile, type ClassicWorkspace } from './lockfile/yarn-classic.ts';
export { lockfileFromModel, lookupKey, modelProblem, nameOfId, type ModelEntry, type Ref, type ResolvedModel } from './lockfile/model.ts';
export { diffLockfiles, type Lockfile, type LockfileKind } from './lockfile/lockfile.ts';
export {
  CLOSURE_FRAME,
  RECORDER,
  RECORDS_FORMAT,
  type ClosurePair,
  type Flag,
  type FlagKind,
  type JsonValue,
  type RecordsFile,
  type ReportedAlias,
  type ReportedConfig,
  type Sources,
  type TestRecord,
  type Unrecorded,
  type UnrecordedReason,
} from './record/types.ts';
export { closureDigest, compareRecords, encodeRecords, environmentDigest, parseRecords, RecordsError } from './record/file.ts';
export { toRepoPath } from './record/path.ts';
export { DIGEST_EXCLUDED, normalizeConfigValue, RUNNER_CONFIG_FRAME, runnerConfigDigest } from './record/config.ts';
export { mergeRecords } from './record/merge.ts';
export type {
  ChildStart,
  FileEvent,
  FileOp,
  ObservedResolution,
  Outcome,
  ProjectEvidence,
  RunEvidence,
  TransformedModule,
  Window,
  NativeReader,
} from './record/evidence.ts';
export { mapLocation, packageNode, type Mapped, type MappingContext } from './record/map-path.ts';
export { buildRecords, type BuildContext, type RunReport } from './record/build.ts';
export { recordContext, type RecordContextInput } from './record/context.ts';
export { EvidenceError } from './record/scope.ts';
export type { ObserveContext } from './record/observe.ts';
export { flagDetails, summarizeRecords, type RecordsSummary } from './record/summary.ts';
