import {createSQLiteRecoveryArchive} from './sqlite-memory-integrity.js';

/** Run every schema transition under one SQLite transaction so process death rolls back DDL and user_version. */
export function migrateSQLiteDatabase(memory, {afterVersionApplied} = {}) {
  return memory.transaction(() => {
    const version = memory.db.prepare('PRAGMA user_version').get().user_version;
    if (version > 4) throw new Error(`Unsupported SQLite memory schema version: ${version}`);
    if (version === 0) memory.db.exec(`
      CREATE TABLE projects (
        project_id TEXT PRIMARY KEY,
        data TEXT NOT NULL CHECK (json_valid(data))
      ) STRICT;
      CREATE TABLE missions (
        project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        mission_id TEXT NOT NULL,
        data TEXT NOT NULL CHECK (json_valid(data)),
        PRIMARY KEY (project_id, mission_id)
      ) STRICT;
      CREATE TABLE events (
        project_id TEXT NOT NULL,
        mission_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        data TEXT NOT NULL CHECK (json_valid(data)),
        PRIMARY KEY (project_id, mission_id, sequence),
        FOREIGN KEY (project_id, mission_id) REFERENCES missions(project_id, mission_id) ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX events_mission_sequence ON events(project_id, mission_id, sequence DESC);
    `);
    if (version < 2) memory.db.exec(`
      CREATE TABLE usage_daily (
        day TEXT PRIMARY KEY,
        data TEXT NOT NULL CHECK (json_valid(data))
      ) STRICT;
      CREATE TABLE usage_records (
        project_id TEXT NOT NULL,
        mission_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        usage_id TEXT NOT NULL,
        data TEXT NOT NULL CHECK (json_valid(data)),
        byte_length INTEGER NOT NULL CHECK (byte_length > 0),
        PRIMARY KEY (project_id, mission_id, sequence),
        UNIQUE (project_id, mission_id, usage_id),
        FOREIGN KEY (project_id, mission_id) REFERENCES missions(project_id, mission_id) ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX usage_records_recent ON usage_records(project_id, mission_id, sequence DESC);
    `);
    if (version < 2) {
      memory.db.exec('PRAGMA user_version = 2');
      afterVersionApplied?.(2);
    }
    if (version < 3) memory.db.exec(`
      CREATE TABLE checkpoints (
        project_id TEXT NOT NULL,
        mission_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        data TEXT NOT NULL CHECK (json_valid(data)),
        PRIMARY KEY (project_id, mission_id, sequence),
        FOREIGN KEY (project_id, mission_id) REFERENCES missions(project_id, mission_id) ON DELETE CASCADE
      ) STRICT;
      CREATE TABLE provider_status (
        provider TEXT PRIMARY KEY,
        data TEXT NOT NULL CHECK (json_valid(data))
      ) STRICT;
    `);
    if (version < 3) {
      memory.db.exec('PRAGMA user_version = 3');
      afterVersionApplied?.(3);
    }
    if (version < 4) createSQLiteRecoveryArchive(memory.db);
    if (version < 4) {
      memory.db.exec('PRAGMA user_version = 4');
      afterVersionApplied?.(4);
    }
  });
}
