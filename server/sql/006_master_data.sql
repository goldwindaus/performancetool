-- Stage 5 schema changes (guide §10.9, Appendix A; Build Decision Register decisions 23 and 24).
-- Department list with heads, DisputeLog on annual allocations only, and the plural grade name.
-- Run once per environment as the Entra administrator, after 001 to 005.

-- §10.9: the department list replaces the 'department' reference values. code stays the key
-- Employee.department holds, so no employee row changes.
CREATE TABLE dbo.Department (
    department_id     UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Department_id DEFAULT NEWID(),
    code              NVARCHAR(80)  NOT NULL,
    name              NVARCHAR(200) NOT NULL,
    head_employee_id  UNIQUEIDENTIFIER NULL,
    is_active         BIT           NOT NULL CONSTRAINT DF_Department_active DEFAULT 1,
    created_at        DATETIME2(3)  NOT NULL CONSTRAINT DF_Department_created DEFAULT SYSUTCDATETIME(),
    updated_at        DATETIME2(3)  NOT NULL CONSTRAINT DF_Department_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Department PRIMARY KEY (department_id),
    CONSTRAINT UQ_Department_code UNIQUE (code),
    CONSTRAINT FK_Department_head FOREIGN KEY (head_employee_id) REFERENCES dbo.Employee (employee_id)
);
CREATE INDEX IX_Department_head ON dbo.Department (head_employee_id);
GO

INSERT INTO dbo.Department (code, name)
SELECT code, label FROM dbo.ReferenceValue WHERE category = 'department';

IF EXISTS (SELECT 1 FROM dbo.Employee e WHERE NOT EXISTS (SELECT 1 FROM dbo.Department d WHERE d.code = e.department))
    THROW 51010, 'An employee holds a department that is not in the department list; fix it before applying 006.', 1;

ALTER TABLE dbo.Employee ADD CONSTRAINT FK_Employee_department FOREIGN KEY (department) REFERENCES dbo.Department (code);

DELETE FROM dbo.ReferenceValue WHERE category = 'department';
ALTER TABLE dbo.ReferenceValue DROP CONSTRAINT CK_ReferenceValue_category;
ALTER TABLE dbo.ReferenceValue ADD CONSTRAINT CK_ReferenceValue_category CHECK (category IN
    ('fte_function','project_stage','project_type_1','project_type_2','criteria_tier'));
GO

-- §11.2: monthly actuals have no dispute workflow, so a dispute always names an annual allocation.
IF EXISTS (SELECT 1 FROM dbo.DisputeLog WHERE actual_id IS NOT NULL)
    THROW 51011, 'DisputeLog holds disputes on monthly actuals; resolve them before applying 006.', 1;

ALTER TABLE dbo.DisputeLog DROP CONSTRAINT CK_DisputeLog_target;
ALTER TABLE dbo.DisputeLog DROP CONSTRAINT FK_DisputeLog_actual;
ALTER TABLE dbo.DisputeLog DROP CONSTRAINT FK_DisputeLog_allocation;
ALTER TABLE dbo.DisputeLog DROP COLUMN actual_id;
ALTER TABLE dbo.DisputeLog ALTER COLUMN allocation_id UNIQUEIDENTIFIER NOT NULL;
ALTER TABLE dbo.DisputeLog ADD CONSTRAINT FK_DisputeLog_allocation FOREIGN KEY (allocation_id) REFERENCES dbo.FteAllocation (allocation_id);
GO

-- §12.4 and §13.2: plural labels. Existing grades are migrated, and the migration is logged.
DECLARE @renamed INT;
ALTER TABLE dbo.EvaluationGrade DROP CONSTRAINT CK_EvaluationGrade_grade;
UPDATE dbo.EvaluationGrade SET grade = 'Exceeding Expectations', updated_at = SYSUTCDATETIME() WHERE grade = 'Exceeds Expectations';
SET @renamed = @@ROWCOUNT;
ALTER TABLE dbo.EvaluationGrade ADD CONSTRAINT CK_EvaluationGrade_grade CHECK (grade IN ('Outstanding','Exceeding Expectations',
    'Meeting Expectations','Needs Improvement','Unsatisfactory'));

UPDATE dbo.ReferenceValue SET label = 'Exceeding Expectations' WHERE category = 'criteria_tier' AND code = 'EE';

DECLARE @summary NVARCHAR(MAX) = (SELECT (SELECT COUNT(*) FROM dbo.Department) AS departments_created,
                                         @renamed AS grades_renamed FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
INSERT INTO dbo.AuditLog (actor_oid, entity_type, entity_id, action, new_state)
VALUES ('migration:006', 'Schema', '006_master_data', 'Migration', @summary);
GO

GRANT SELECT, INSERT, UPDATE ON dbo.Department TO epmt_app;
GO
