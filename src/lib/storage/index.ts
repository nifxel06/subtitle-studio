export {
  SubtitleStudioDB,
  getStudioDb,
  saveProject,
  loadProject,
  listProjects,
  deleteProject,
  saveGlossaryRecord,
  listGlossaryRecords,
  deleteGlossaryRecord,
  type ProjectRecord,
  type CheckpointRecord,
  type GlossaryRecord,
} from "@/lib/storage/db";

export {
  getStorageMode,
  setStorageMode,
  saveProviderConfig,
  loadProviderConfig,
  saveMtConfig,
  loadMtConfig,
  clearMtConfig,
  clearAllKeys,
  type KeyStorageMode,
} from "@/lib/storage/keys";

export {
  WORKSPACE_BACKUP_SCHEMA_VERSION,
  exportWorkspaceBackup,
  parseWorkspaceBackup,
  type ParsedWorkspaceBackup,
  type WorkspaceBackupPayload,
} from "@/lib/storage/backup";
