import {SQLiteMemory} from '../src/sqlite-memory.js';

const [file, serializedRecord] = process.argv.slice(2);
if (!file || !serializedRecord) process.exit(72);

const memory = new SQLiteMemory(file);
const transaction = memory.transaction.bind(memory);
memory.transaction = fn => transaction(() => {
  const result = fn();
  process.exit(73);
  return result;
});
await memory.appendSystemProviderTerminalReconciliation(JSON.parse(serializedRecord));
process.exit(74);
