const { sql } = require('./pool');

// The only write path to AuditLog (guide §7.4, C-7). It has no update or delete counterpart anywhere.
async function appendAudit(transaction, { actor, entityType, entityId, action, previous, next }) {
  await new sql.Request(transaction)
    .input('actor_oid', sql.NVarChar(64), actor.oid)
    .input('actor_employee_id', sql.UniqueIdentifier, actor.employeeId || null)
    .input('entity_type', sql.NVarChar(40), entityType)
    .input('entity_id', sql.NVarChar(64), String(entityId))
    .input('action', sql.NVarChar(60), action)
    .input('previous_state', sql.NVarChar(sql.MAX), previous == null ? null : JSON.stringify(previous))
    .input('new_state', sql.NVarChar(sql.MAX), next == null ? null : JSON.stringify(next))
    .query(`INSERT INTO dbo.AuditLog (actor_oid, actor_employee_id, entity_type, entity_id, action, previous_state, new_state)
            VALUES (@actor_oid, @actor_employee_id, @entity_type, @entity_id, @action, @previous_state, @new_state)`);
}

module.exports = { appendAudit };
