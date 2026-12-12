import {createSQLiteRecoveryArchive} from './sqlite-memory-integrity.js';

/** Run every schema transition under one SQLite transaction so process death rolls back DDL and user_version. */
export function migrateSQLiteDatabase(memory, {afterVersionApplied} = {}) {
  return memory.transaction(() => {
    const version = memory.db.prepare('PRAGMA user_version').get().user_version;
    if (version > 8) throw new Error(`Unsupported SQLite memory schema version: ${version}`);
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
    if (version < 5) {
      memory.db.exec(`
        CREATE TABLE budget_reservations (
          reservation_id TEXT PRIMARY KEY,
          day TEXT NOT NULL,
          scope TEXT NOT NULL CHECK (scope IN ('mission', 'system')),
          project_id TEXT,
          mission_id TEXT,
          calls INTEGER NOT NULL CHECK (calls >= 0),
          tokens INTEGER NOT NULL CHECK (tokens >= 0),
          cost REAL NOT NULL CHECK (cost >= 0),
          data TEXT NOT NULL CHECK (json_valid(data)),
          CHECK ((scope = 'mission' AND project_id IS NOT NULL AND mission_id IS NOT NULL) OR
                 (scope = 'system' AND project_id IS NULL AND mission_id IS NULL))
        ) STRICT;
        CREATE INDEX budget_reservations_day ON budget_reservations(day);
        CREATE INDEX budget_reservations_project ON budget_reservations(project_id);
        CREATE INDEX budget_reservations_mission ON budget_reservations(project_id, mission_id);
      `);
      const insert = memory.db.prepare(`INSERT INTO budget_reservations
        (reservation_id, day, scope, project_id, mission_id, calls, tokens, cost, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const seen = new Set();
      for (const row of memory.db.prepare('SELECT day, data FROM usage_daily ORDER BY day').iterate()) {
        const daily = JSON.parse(row.data);
        const pending = daily?._budget_reservations;
        if (pending === undefined) continue;
        if (!pending || typeof pending !== 'object' || Array.isArray(pending)) throw new Error(`Invalid budget reservation bucket for ${row.day}`);
        for (const [id, item] of Object.entries(pending)) {
          if (seen.has(id) || !item || item.id !== id || item.day !== row.day || !['mission', 'system'].includes(item.scope) ||
              !Number.isInteger(item.calls) || item.calls < 0 || !Number.isInteger(item.tokens) || item.tokens < 0 ||
              !Number.isFinite(item.cost) || item.cost < 0 ||
              (item.scope === 'mission' && (typeof item.project_id !== 'string' || typeof item.mission_id !== 'string'))) {
            throw new Error(`Invalid or duplicate budget reservation ${id}`);
          }
          seen.add(id);
          insert.run(id, row.day, item.scope, item.project_id ?? null, item.mission_id ?? null, item.calls, item.tokens, item.cost, JSON.stringify(item));
        }
      }
      memory.db.exec('PRAGMA user_version = 5');
      afterVersionApplied?.(5);
    }
    if (version < 6) {
      memory.db.exec(`
        CREATE TABLE system_provider_attempt_events (
          sequence INTEGER PRIMARY KEY AUTOINCREMENT,
          attempt_id TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('prepared', 'submitted', 'succeeded', 'failed_before_effect', 'unknown')),
          data TEXT NOT NULL CHECK (json_valid(data)),
          UNIQUE (attempt_id, state)
        ) STRICT;
        CREATE INDEX system_provider_attempt_events_attempt_sequence
          ON system_provider_attempt_events(attempt_id, sequence);
      `);
      memory.db.exec('PRAGMA user_version = 6');
      afterVersionApplied?.(6);
    }
    if (version < 7) {
      memory.db.exec(`
        CREATE TABLE system_provider_reconciliations (
          action_id TEXT PRIMARY KEY,
          attempt_id TEXT NOT NULL UNIQUE,
          data TEXT NOT NULL CHECK (json_valid(data))
        ) STRICT;
      `);
      memory.db.exec('PRAGMA user_version = 7');
      afterVersionApplied?.(7);
    }
    if (version < 8) {
      memory.db.exec(`
        CREATE TABLE system_provider_reconciliations_v8 (
          action_id TEXT PRIMARY KEY,
          attempt_id TEXT NOT NULL,
          data TEXT NOT NULL CHECK (json_valid(data))
        ) STRICT;
        INSERT INTO system_provider_reconciliations_v8(action_id, attempt_id, data)
          SELECT action_id, attempt_id, data FROM system_provider_reconciliations ORDER BY rowid;
        DROP TABLE system_provider_reconciliations;
        ALTER TABLE system_provider_reconciliations_v8 RENAME TO system_provider_reconciliations;
        PRAGMA user_version = 8;
      `);
      afterVersionApplied?.(8);
    }
  });
}
