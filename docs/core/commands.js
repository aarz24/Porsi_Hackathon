import { createAgent } from './agent.js';

// Work with a private copy. Only the database transaction can publish it.
// In particular, browser storage recovery must never overwrite a damaged row.
export function openRecord(journal = null) {
  let value = journal;
  const storage = {
    mode: 'SQLite',
    getItem() { return value; },
    setItem(key, next) { value = next; },
  };
  const agent = createAgent({ storage });
  if (journal !== null && (typeof journal !== 'string' || value !== journal)) {
    throw new Error('Could not verify saved shift.');
  }
  return {
    agent,
    snapshot() {
      return { journal: value, history: agent.history, blocked: !agent.current };
    },
  };
}

// Both editions apply the same domain operations. The database server
// reconstructs the shift itself. No command accepts a plan or a journal.
export function execute(agent, command) {
  const { op, id, target, changes, strategy, index } = command;
  switch (op) {
    case 'edit': return agent.edit({ id, ...command.change });
    case 'cancel': return agent.cancel(id, target);
    case 'message': return agent.applyReviewed(id, changes);
    case 'simulate': return agent.applyBatch(id, changes, strategy);
    case 'restore': return agent.restore(id, index);
    case 'undo':
      if (!agent.canUndo) throw new Error('Nothing to undo');
      return agent.undo();
    case 'reset': return agent.reset();
    default: throw new Error('Unknown dispatch command');
  }
}
