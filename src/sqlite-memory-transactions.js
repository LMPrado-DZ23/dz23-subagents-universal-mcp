function run(memory, begin, fn, label) {
  memory.db.exec(begin);
  memory.transactionActive = true;
  try {
    const result = fn();
    if (result && typeof result.then === 'function') throw new TypeError(`SQLiteMemory ${label} must be synchronous`);
    memory.db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      if (memory.db.isTransaction !== false) memory.db.exec('ROLLBACK');
    } catch (rollbackError) {
      if (!/no transaction is active/i.test(rollbackError.message)) error.rollbackError = rollbackError;
    }
    throw error;
  } finally {
    memory.transactionActive = false;
  }
}

export const runSQLiteTransaction = (memory, fn) => run(memory, 'BEGIN IMMEDIATE', fn, 'transactions');
export const runSQLiteReadTransaction = (memory, fn) => run(memory, 'BEGIN', fn, 'read transactions');
