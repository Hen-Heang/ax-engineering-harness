export { validateProject, validateDeclaration } from './config/validate.js';
export type { ValidationResult, ConfigIssue } from './config/validate.js';
export { parseProject, loadProject } from './config/load.js';
export { checkContextFiles } from './core/context/resolve.js';
export { getProfile, isComposed, profileIds } from './core/profiles/registry.js';
export { analyzeImpact } from './core/profiles/areas.js';
export type { AreaImpact } from './core/profiles/areas.js';
export { confirmProfile } from './core/profiles/confirm.js';
export type { ConfirmationReport, ConfirmationStatus } from './core/profiles/confirm.js';
export { resolveProject } from './core/profiles/resolve.js';
export type {
  CommandSource, ResolutionResult, ResolvedArea, ResolvedCommand, ResolvedProject, ResolveOptions,
} from './core/profiles/resolve.js';
export { buildSystemIds, checkEvidence, currentPlatform, detectBuildSystems, directoryExists, selectBuildSystem } from './core/buildsystem/detect.js';
export type {
  BuildSystemId, BuildSystemSelection, EvidenceReport, Platform, ResolvedRunner, RunnerAvailability,
} from './core/buildsystem/detect.js';
export {
  adapterIds, agentIds, consistencyErrors, getAdapter, getAgent, getSkill, skillIds,
} from './core/agents/registry.js';
export {
  capabilityIds, deniedCapabilityIds, getCapability, policy, requiresHumanApproval,
} from './core/permissions/policy.js';
export type { Capability } from './core/permissions/policy.js';
export {
  capabilityForOperation, databasePolicy, DATABASE_ENVIRONMENTS, DATABASE_OPERATIONS,
  getDatabaseRule, isDatabaseEnvironment, isDatabaseOperation,
} from './core/database/policy.js';
export type {
  DatabaseDecisionKind, DatabaseEnvironment, DatabaseOperation, DatabaseRule,
} from './core/database/policy.js';
export {
  databaseApprovalCovers, evaluateDatabaseOperation, isDatabaseOperationAllowed,
} from './core/database/evaluate.js';
export type {
  DatabaseApproval, DatabaseApprovalGap, DatabaseDecision, DatabaseDenialReason,
  DatabaseOperationRequest, DatabaseOutcome,
} from './core/database/evaluate.js';
export {
  databaseBindings, decideDatabaseToolCall, isDatabaseToolCallAllowed, parseDatabaseToolCall,
} from './core/database/tool-call.js';
export type {
  DatabaseToolCall, DatabaseToolCallDecision, DatabaseToolCallRefusal, DatabaseToolCallRequest,
} from './core/database/tool-call.js';
export type { DatabasePolicyDefinition } from './config/database-policy.generated.js';
export type { DatabaseMcpServer, DatabaseMcpTool, DatabaseTarget } from './config/project.generated.js';
export { can, capabilityMatrix, requiredTools } from './core/permissions/decide.js';
export type { MatrixRow } from './core/permissions/decide.js';
export { authorize, CLI_CAPABILITIES, isAllowed, toolEnabled } from './core/permissions/authorize.js';
export type {
  Actor, AuthorizationDecision, AuthorizationOutcome, AuthorizationRequest, DenialReason,
  HumanApproval,
} from './core/permissions/authorize.js';
export type { ProjectConfig } from './config/project.generated.js';
export type { ProfileDefinition } from './config/profile.generated.js';
export type { AgentDefinition } from './config/agent.generated.js';
export type { SkillDefinition } from './config/skill.generated.js';
export type { AdapterDefinition } from './config/adapter.generated.js';
export type { PolicyDefinition } from './config/policy.generated.js';
export {
  initialStatuses, pipeline, pipelinePassed, planQuality, summarize,
} from './core/quality/plan.js';
export type { GateOutcome, GatePlan, GateReadiness, GateStatus, Stage } from './core/quality/plan.js';
export { authorizeExecution, EXECUTION_CAPABILITY, executeQualityPlan } from './core/quality/execute.js';
export type {
  ExecuteQualityPlanOptions, QualityActor, QualityCommandRunner, QualityExecutionResult,
  QualityFinalStatus, QualityGateOutcome, QualityGateReason, QualityGateResult,
} from './core/quality/execute.js';
export {
  canRetry, canTransition, checkTransition, getState, isFailurePath, workflow, workflowStateIds,
} from './core/workflow/lifecycle.js';
export type { TransitionCheck, WorkflowState } from './core/workflow/lifecycle.js';
export { evalIds, getEval, scoreEval } from './core/evals/registry.js';
export type { EvalScore } from './core/evals/registry.js';
export { buildRunRecord, createRunId, getRun, isMeasured, runIds, validateRunRecord } from './core/observability/run.js';
export type { RunRecordInputs, RunValidation } from './core/observability/run.js';
export { loadRunRecord, MAX_RUN_RECORD_BYTES, persistRunRecord } from './core/observability/storage.js';
export type { LoadRunResult, PersistRunResult } from './core/observability/storage.js';
export { detectStack, planInit, toProjectName } from './core/init/plan.js';
export type {
  AdapterPack, Detection, InitOptions, InitPlan, PlannedFile, PlannedFileStatus,
} from './core/init/plan.js';
export { claudeEntrypoint, claudePack } from './adapters/claude/pack.js';
export type { ClaudePackFile } from './adapters/claude/pack.js';
export {
  applyClaudeMigration, CLAUDE_SKILL_RENAMES, legacyCommands, migrationSettled, planClaudeMigration,
} from './adapters/claude/legacy.js';
export type {
  MigrationItem, MigrationOutcome, MigrationPlan, MigrationResult, MigrationStatus, SkillRename,
} from './adapters/claude/legacy.js';
export { inspectClaudeMcp, MCP_CONFIG_FILES } from './adapters/claude/mcp.js';
export type {
  McpFinding, McpFindingKind, McpInspection, McpServerState, McpServerStatus,
} from './adapters/claude/mcp.js';
export { GLOBAL_SKILL, GLOBAL_SKILL_PATH } from './adapters/claude/global-skill.js';
export {
  claudeConfigDirectory, globalSkillFile, installGlobalSkill, planGlobalSkill,
} from './adapters/claude/install.js';
export type {
  InstallOptions, InstallOutcome, InstallResult, SkillPlan, SkillState,
} from './adapters/claude/install.js';
export { applyInit } from './core/init/apply.js';
export type { ApplyResult, WriteOutcome, WriteResult } from './core/init/apply.js';
export { detectCapabilities, MAX_MANIFEST_BYTES } from './core/capability/detect.js';
export {
  discoverInventory, DISCOVERABLE_PATHS, INVENTORY_AREAS, INVENTORY_BOUNDS, isDiscoverablePath,
} from './core/inventory/discover.js';
export type {
  InventoryArea, InventoryAreaId, InventoryFinding, InventoryStatus, ProjectInventory,
} from './core/inventory/discover.js';
export { DEPENDENCY_FIELDS, readManifest, readPackageManifest } from './core/manifest/read.js';
export type { PackageManifest } from './core/manifest/read.js';
export type { CapabilityEvidence } from './core/capability/detect.js';
export { inspectProject } from './core/doctor/inspect.js';
export type {
  CommandAvailability, ContextFinding, ContextGap, DoctorOptions, DoctorReport, QualityFinding,
  ToolFinding,
} from './core/doctor/inspect.js';
export { checkHandoffDocument, requiredHandoffSections, validateHandoffRecord } from './core/handoff/check.js';
export type { HandoffValidation } from './core/handoff/check.js';
export type { PipelineDefinition } from './config/pipeline.generated.js';
export type { WorkflowDefinition } from './config/workflow.generated.js';
export type { EvalDefinition } from './config/eval.generated.js';
export type { RunRecord } from './config/run.generated.js';
export type { HandoffRecord } from './config/handoff.generated.js';
export { architecture, architectureErrors, getArchitectureNode } from './core/architecture/registry.js';
export type { ArchitectureEdge, ArchitectureNode } from './core/architecture/registry.js';
export type { ArchitectureDefinition } from './config/architecture.generated.js';
export { resolveExecutable, toArgv } from './core/execution/executable.js';
export type { ArgvResult, ArgvRefusal } from './core/execution/executable.js';
export { buildBatchCommandLine, DEFAULT_MAX_OUTPUT_BYTES, parseCommand, runCommand } from './core/execution/index.js';
export type {
  CommandExecutionResult, CommandExecutionStatus, CommandLauncher, CommandParseResult,
  CommandRunnerOptions, ParsedCommand, UnsupportedCommandReason,
} from './core/execution/index.js';
