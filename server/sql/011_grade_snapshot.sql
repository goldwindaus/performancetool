-- Stage 8 (guide §13.2, FR-09, FR-10; Build Decision Register decision 33): each grade keeps the exact
-- objective it was given against - title, KPI target, weighting and the three criteria - so a later
-- edit can never make a grade look like it rated something else.

ALTER TABLE dbo.EvaluationGrade ADD objective_snapshot NVARCHAR(MAX) NULL
    CONSTRAINT CK_EvaluationGrade_snapshot_json CHECK (objective_snapshot IS NULL OR ISJSON(objective_snapshot) = 1);
GO

-- Grades given before this script carry the objective as it stands now; the migration is logged.
DECLARE @backfilled INT;
UPDATE g SET objective_snapshot = (
    SELECT o.title, o.kpi_target, o.weighting, o.eval_meeting_expectations, o.eval_exceeds_expectations, o.eval_outstanding
    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER)
FROM dbo.EvaluationGrade g JOIN dbo.Objective o ON o.objective_id = g.objective_id
WHERE g.objective_snapshot IS NULL;
SET @backfilled = @@ROWCOUNT;
DECLARE @summary NVARCHAR(MAX) = (SELECT @backfilled AS grades_backfilled FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
INSERT INTO dbo.AuditLog (actor_oid, entity_type, entity_id, action, new_state)
VALUES ('migration:011', 'Schema', '011_grade_snapshot', 'Migration', @summary);
GO
