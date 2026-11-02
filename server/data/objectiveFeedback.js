const { sql } = require('./pool');
const { appendAudit } = require('./audit');
const { HttpError, inTransaction, readOne, GUID_RE } = require('./repository');
const { authorizeObjectiveRole } = require('./access');
const { Objective } = require('./definitions');

const ROLES = ['LM', 'BO'];
const GRADES = ['Outstanding', 'Exceeding Expectations', 'Meeting Expectations', 'Needs Improvement', 'Unsatisfactory'];

function assertRole(role) {
  if (!ROLES.includes(role)) throw new HttpError(400, `role must be one of: ${ROLES.join(', ')}`);
}

const actorOf = ctx => ({ oid: ctx.oid, employeeId: ctx.employeeId || null });

async function requireObjective(tx, objectiveId) {
  const objective = GUID_RE.test(String(objectiveId)) ? await readOne(Objective, tx, objectiveId) : null;
  if (!objective) throw new HttpError(404, 'Not found');
  return objective;
}

// §13.1, §13.2 (decision 33): feedback and grades are given on an agreed objective only, the one the
// employee acknowledged, so they always rate what was actually agreed.
function requireAgreed(objective) {
  if (objective.approval_status !== 'approved') {
    throw new HttpError(409, 'Feedback and grades are given once the objective has been agreed and acknowledged');
  }
}

// Pure: the objective as graded, kept with the grade (FR-09, FR-10).
function snapshotOf(objective) {
  const { title, kpi_target, weighting, eval_meeting_expectations, eval_exceeds_expectations, eval_outstanding } = objective;
  return { title, kpi_target, weighting, eval_meeting_expectations, eval_exceeds_expectations, eval_outstanding };
}

// Entries and grades are the signed-in person's own (FR-08, FR-10): they must hold the LM or BO
// relationship to the objective (decision 22), and the entry is attributed to them.
function addFeedback(objectiveId, { role, text }, ctx) {
  assertRole(role);
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'text is required');
  return inTransaction(async tx => {
    const objective = await requireObjective(tx, objectiveId);
    await authorizeObjectiveRole(ctx, tx, objective, role);
    requireAgreed(objective);
    const r = await new sql.Request(tx)
      .input('objective_id', sql.UniqueIdentifier, objectiveId)
      .input('author_id', sql.UniqueIdentifier, ctx.employeeId)
      .input('role', sql.NVarChar(2), role)
      .input('text', sql.NVarChar(sql.MAX), text.trim())
      .query(`INSERT INTO dbo.Feedback (objective_id, author_id, author_role, entry_text)
              OUTPUT INSERTED.feedback_id
              VALUES (@objective_id, @author_id, @role, @text)`);
    const entry = { id: r.recordset[0].feedback_id.toLowerCase(), objective_id: objectiveId, role, text: text.trim() };
    await appendAudit(tx, { actor: actorOf(ctx), entityType: 'Feedback', entityId: entry.id, action: 'create', previous: null, next: entry });
    return readOne(Objective, tx, objectiveId);
  });
}

function removeFeedback(objectiveId, feedbackId, ctx) {
  if (!GUID_RE.test(String(feedbackId))) throw new HttpError(404, 'Not found');
  return inTransaction(async tx => {
    await requireObjective(tx, objectiveId);
    const existing = await new sql.Request(tx)
      .input('objective_id', sql.UniqueIdentifier, objectiveId)
      .input('feedback_id', sql.UniqueIdentifier, feedbackId)
      .query('SELECT author_id FROM dbo.Feedback WHERE feedback_id = @feedback_id AND objective_id = @objective_id');
    if (!existing.recordset.length) throw new HttpError(404, 'Not found');
    if (!ctx.employeeId || existing.recordset[0].author_id.toLowerCase() !== ctx.employeeId.toLowerCase()) {
      throw new HttpError(403, 'Only the author can delete a feedback entry');
    }
    const r = await new sql.Request(tx)
      .input('feedback_id', sql.UniqueIdentifier, feedbackId)
      .query(`DELETE FROM dbo.Feedback
              OUTPUT DELETED.feedback_id, DELETED.author_id, DELETED.author_role, DELETED.entry_text, DELETED.created_at
              WHERE feedback_id = @feedback_id`);
    await appendAudit(tx, { actor: actorOf(ctx), entityType: 'Feedback', entityId: feedbackId, action: 'delete', previous: r.recordset[0], next: null });
    return readOne(Objective, tx, objectiveId);
  });
}

function setGrade(objectiveId, { role, grade, comments }, ctx) {
  assertRole(role);
  if (!GRADES.includes(grade)) throw new HttpError(400, `grade must be one of: ${GRADES.join(', ')}`);
  return inTransaction(async tx => {
    const objective = await requireObjective(tx, objectiveId);
    await authorizeObjectiveRole(ctx, tx, objective, role);
    requireAgreed(objective);
    const snapshot = JSON.stringify(snapshotOf(objective));
    const prev = await new sql.Request(tx)
      .input('objective_id', sql.UniqueIdentifier, objectiveId)
      .input('role', sql.NVarChar(2), role)
      .query('SELECT grade_id, grader_id, grade, comments FROM dbo.EvaluationGrade WHERE objective_id = @objective_id AND grader_role = @role');
    const previous = prev.recordset[0] || null;
    await new sql.Request(tx)
      .input('objective_id', sql.UniqueIdentifier, objectiveId)
      .input('grader_id', sql.UniqueIdentifier, ctx.employeeId)
      .input('role', sql.NVarChar(2), role)
      .input('grade', sql.NVarChar(30), grade)
      .input('comments', sql.NVarChar(sql.MAX), comments || null)
      .input('snapshot', sql.NVarChar(sql.MAX), snapshot)
      .query(previous
        ? `UPDATE dbo.EvaluationGrade SET grader_id = @grader_id, grade = @grade, comments = @comments, objective_snapshot = @snapshot,
             updated_at = SYSUTCDATETIME()
           WHERE objective_id = @objective_id AND grader_role = @role`
        : `INSERT INTO dbo.EvaluationGrade (objective_id, grader_id, grader_role, grade, comments, objective_snapshot)
           VALUES (@objective_id, @grader_id, @role, @grade, @comments, @snapshot)`);
    await appendAudit(tx, {
      actor: actorOf(ctx), entityType: 'EvaluationGrade', entityId: `${objectiveId}:${role}`,
      action: previous ? 'update' : 'create', previous, next: { grader_id: ctx.employeeId, grade, comments: comments || null, objective: JSON.parse(snapshot) },
    });
    return readOne(Objective, tx, objectiveId);
  });
}

module.exports = { addFeedback, removeFeedback, setGrade, snapshotOf, GRADES };
