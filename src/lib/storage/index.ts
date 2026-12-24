export {
  SubtitleStudioDB,
  getStudioDb,
  saveProject,
  loadProject,
  listProjects,
  deleteProject,
  deleteProjects,
  saveGlossaryRecord,
  listGlossaryRecords,
  getGlossaryRecord,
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
  saveProfileKeys,
  loadProfileKeys,
  deleteProfileKeys,
  clearAllKeys,
  type KeyStorageMode,
  type ProfileKeyBundle,
} from "@/lib/storage/keys";

export {
  LocalProfileStorageAdapter,
  generateProfileUuid,
  sanitizeProfileForStorage,
  getProfileStorageAdapter,
  setProfileStorageAdapter,
  type ProfileSyncStatus,
  type StudioProfile,
  type ProfileSyncPayload,
  type ProfileStorageAdapter,
} from "@/lib/storage/profileAdapter";

export {
  listProfiles,
  getActiveProfileId,
  saveProfile,
  loadProfileWithKeys,
  applyProfile,
  renameProfile,
  deleteProfile,
  hasCompletedSetup,
  markSetupCompleted,
  type SaveProfileInput,
  type AppliedProfileResult,
} from "@/lib/storage/profiles";

export {
  getRecentLanguages,
  recordRecentLanguage,
  clearRecentLanguages,
} from "@/lib/storage/recentLanguages";

export {
  WORKSPACE_BACKUP_SCHEMA_VERSION,
  exportWorkspaceBackup,
  parseWorkspaceBackup,
  type ParsedWorkspaceBackup,
  type WorkspaceBackupPayload,
} from "@/lib/storage/backup";

export {
  listTermLockGlossaries,
  ensureDefaultGlossary,
  createTermLockGlossary,
  saveTermLockGlossary,
  renameTermLockGlossary,
  deleteTermLockGlossary,
  getActiveGlossaryId,
  setActiveGlossaryId,
  getTermLockEnabled,
  setTermLockEnabled,
  type HydratedGlossariesState,
} from "@/lib/storage/glossaries";
