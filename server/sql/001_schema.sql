-- 4.5 EPMT Phase 1 schema (Azure SQL Database). Build Decision Register decisions 12 and 13.
-- Run once per environment as the Entra administrator, through scripts/apply-sql.js (one transaction per file).

CREATE TABLE dbo.ReferenceValue (
    category    NVARCHAR(40)  NOT NULL,
    code        NVARCHAR(80)  NOT NULL,
    label       NVARCHAR(200) NOT NULL,
    sort_order  INT           NOT NULL DEFAULT 0,
    is_active   BIT           NOT NULL DEFAULT 1,
    CONSTRAINT PK_ReferenceValue PRIMARY KEY (category, code),
    CONSTRAINT CK_ReferenceValue_category CHECK (category IN
        ('department','fte_function','project_stage','project_type_1','project_type_2','criteria_tier'))
);

CREATE TABLE dbo.Employee (
    employee_id       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Employee_id DEFAULT NEWID(),
    oa_number         NVARCHAR(40)  NOT NULL,
    full_name         NVARCHAR(200) NOT NULL,
    email             NVARCHAR(254) NOT NULL,
    position_title    NVARCHAR(200) NOT NULL,
    department        NVARCHAR(80)  NOT NULL,
    fte_function      NVARCHAR(80)  NULL,
    line_manager_id   UNIQUEIDENTIFIER NULL,
    total_fte         DECIMAL(4,3)  NOT NULL CONSTRAINT DF_Employee_total_fte DEFAULT 1.0,
    status            NVARCHAR(20)  NOT NULL CONSTRAINT DF_Employee_status DEFAULT 'active',
    termination_date  DATE          NULL,
    created_at        DATETIME2(3)  NOT NULL CONSTRAINT DF_Employee_created DEFAULT SYSUTCDATETIME(),
    updated_at        DATETIME2(3)  NOT NULL CONSTRAINT DF_Employee_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Employee PRIMARY KEY (employee_id),
    CONSTRAINT UQ_Employee_oa UNIQUE (oa_number),
    CONSTRAINT UQ_Employee_email UNIQUE (email),
    CONSTRAINT FK_Employee_line_manager FOREIGN KEY (line_manager_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_Employee_not_own_manager CHECK (line_manager_id IS NULL OR line_manager_id <> employee_id),
    CONSTRAINT CK_Employee_total_fte CHECK (total_fte > 0 AND total_fte <= 2),
    CONSTRAINT CK_Employee_status CHECK (status IN ('active','inactive','on_leave')),
    CONSTRAINT CK_Employee_termination CHECK (status <> 'inactive' OR termination_date IS NOT NULL)
);
CREATE INDEX IX_Employee_line_manager ON dbo.Employee (line_manager_id);

CREATE TABLE dbo.CostCentre (
    cost_centre_id       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_CostCentre_id DEFAULT NEWID(),
    code                 NVARCHAR(40)  NOT NULL,
    name                 NVARCHAR(200) NOT NULL,
    project_stage        NVARCHAR(80)  NULL,
    legend               NVARCHAR(200) NULL,
    project_type_1       NVARCHAR(80)  NULL,
    project_type_2       NVARCHAR(80)  NULL,
    capitalisation_flag  BIT           NOT NULL CONSTRAINT DF_CostCentre_cap DEFAULT 0,
    status               NVARCHAR(20)  NOT NULL CONSTRAINT DF_CostCentre_status DEFAULT 'active',
    bo1_id               UNIQUEIDENTIFIER NULL,
    bo2_id               UNIQUEIDENTIFIER NULL,
    total_fte_budget     DECIMAL(8,3)  NULL,
    created_at           DATETIME2(3)  NOT NULL CONSTRAINT DF_CostCentre_created DEFAULT SYSUTCDATETIME(),
    updated_at           DATETIME2(3)  NOT NULL CONSTRAINT DF_CostCentre_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_CostCentre PRIMARY KEY (cost_centre_id),
    CONSTRAINT UQ_CostCentre_code UNIQUE (code),
    CONSTRAINT FK_CostCentre_bo1 FOREIGN KEY (bo1_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT FK_CostCentre_bo2 FOREIGN KEY (bo2_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_CostCentre_status CHECK (status IN ('active','planned','completed','on_hold')),
    CONSTRAINT CK_CostCentre_budget CHECK (total_fte_budget IS NULL OR total_fte_budget >= 0)
);
CREATE INDEX IX_CostCentre_bo1 ON dbo.CostCentre (bo1_id);
CREATE INDEX IX_CostCentre_bo2 ON dbo.CostCentre (bo2_id);

CREATE TABLE dbo.FteAllocation (
    allocation_id   UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_FteAllocation_id DEFAULT NEWID(),
    employee_id     UNIQUEIDENTIFIER NOT NULL,
    cost_centre_id  UNIQUEIDENTIFIER NOT NULL,
    year            SMALLINT      NOT NULL,
    q1_fte          DECIMAL(4,3)  NOT NULL CONSTRAINT DF_FteAllocation_q1 DEFAULT 0,
    q2_fte          DECIMAL(4,3)  NOT NULL CONSTRAINT DF_FteAllocation_q2 DEFAULT 0,
    q3_fte          DECIMAL(4,3)  NOT NULL CONSTRAINT DF_FteAllocation_q3 DEFAULT 0,
    q4_fte          DECIMAL(4,3)  NOT NULL CONSTRAINT DF_FteAllocation_q4 DEFAULT 0,
    status          NVARCHAR(20)  NOT NULL CONSTRAINT DF_FteAllocation_status DEFAULT 'submitted',
    created_at      DATETIME2(3)  NOT NULL CONSTRAINT DF_FteAllocation_created DEFAULT SYSUTCDATETIME(),
    updated_at      DATETIME2(3)  NOT NULL CONSTRAINT DF_FteAllocation_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_FteAllocation PRIMARY KEY (allocation_id),
    CONSTRAINT UQ_FteAllocation UNIQUE (employee_id, cost_centre_id, year),
    CONSTRAINT FK_FteAllocation_employee FOREIGN KEY (employee_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT FK_FteAllocation_cc FOREIGN KEY (cost_centre_id) REFERENCES dbo.CostCentre (cost_centre_id),
    CONSTRAINT CK_FteAllocation_quarters CHECK (q1_fte BETWEEN 0 AND 2 AND q2_fte BETWEEN 0 AND 2
                                             AND q3_fte BETWEEN 0 AND 2 AND q4_fte BETWEEN 0 AND 2),
    CONSTRAINT CK_FteAllocation_status CHECK (status IN ('submitted','approved','disputed','adjusted'))
);
CREATE INDEX IX_FteAllocation_cc ON dbo.FteAllocation (cost_centre_id, year);

CREATE TABLE dbo.FteActual (
    actual_id        UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_FteActual_id DEFAULT NEWID(),
    employee_id      UNIQUEIDENTIFIER NOT NULL,
    cost_centre_id   UNIQUEIDENTIFIER NOT NULL,
    year             SMALLINT      NOT NULL,
    month            TINYINT       NOT NULL,
    forecast_fte     DECIMAL(4,3)  NOT NULL CONSTRAINT DF_FteActual_forecast DEFAULT 0,
    actual_fte       DECIMAL(4,3)  NOT NULL CONSTRAINT DF_FteActual_actual DEFAULT 0,
    adjusted_fte     DECIMAL(4,3)  NULL,
    adjustment_note  NVARCHAR(2000) NULL,
    notes            NVARCHAR(2000) NULL,
    status           NVARCHAR(20)  NOT NULL CONSTRAINT DF_FteActual_status DEFAULT 'draft',
    created_at       DATETIME2(3)  NOT NULL CONSTRAINT DF_FteActual_created DEFAULT SYSUTCDATETIME(),
    updated_at       DATETIME2(3)  NOT NULL CONSTRAINT DF_FteActual_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_FteActual PRIMARY KEY (actual_id),
    CONSTRAINT UQ_FteActual UNIQUE (employee_id, cost_centre_id, year, month),
    CONSTRAINT FK_FteActual_employee FOREIGN KEY (employee_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT FK_FteActual_cc FOREIGN KEY (cost_centre_id) REFERENCES dbo.CostCentre (cost_centre_id),
    CONSTRAINT CK_FteActual_month CHECK (month BETWEEN 1 AND 12),
    CONSTRAINT CK_FteActual_values CHECK (forecast_fte BETWEEN 0 AND 2 AND actual_fte BETWEEN 0 AND 2
                                       AND (adjusted_fte IS NULL OR adjusted_fte BETWEEN 0 AND 2)),
    CONSTRAINT CK_FteActual_status CHECK (status IN ('draft','submitted','approved','rejected','adjusted'))
);
CREATE INDEX IX_FteActual_cc ON dbo.FteActual (cost_centre_id, year, month);

CREATE TABLE dbo.DisputeLog (
    dispute_id       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DisputeLog_id DEFAULT NEWID(),
    allocation_id    UNIQUEIDENTIFIER NULL,
    actual_id        UNIQUEIDENTIFIER NULL,
    raised_by_id     UNIQUEIDENTIFIER NOT NULL,
    disputed_amount  DECIMAL(4,3)  NULL,
    reason           NVARCHAR(2000) NOT NULL,
    resolution       NVARCHAR(20)  NULL,
    resolved_by_id   UNIQUEIDENTIFIER NULL,
    resolved_at      DATETIME2(3)  NULL,
    created_at       DATETIME2(3)  NOT NULL CONSTRAINT DF_DisputeLog_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_DisputeLog PRIMARY KEY (dispute_id),
    CONSTRAINT FK_DisputeLog_allocation FOREIGN KEY (allocation_id) REFERENCES dbo.FteAllocation (allocation_id),
    CONSTRAINT FK_DisputeLog_actual FOREIGN KEY (actual_id) REFERENCES dbo.FteActual (actual_id),
    CONSTRAINT FK_DisputeLog_raised_by FOREIGN KEY (raised_by_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT FK_DisputeLog_resolved_by FOREIGN KEY (resolved_by_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_DisputeLog_target CHECK ((allocation_id IS NOT NULL AND actual_id IS NULL)
                                        OR (allocation_id IS NULL AND actual_id IS NOT NULL)),
    CONSTRAINT CK_DisputeLog_resolution CHECK (resolution IS NULL OR resolution IN ('Reallocated','Overhead')),
    CONSTRAINT CK_DisputeLog_resolved CHECK ((resolution IS NULL AND resolved_by_id IS NULL AND resolved_at IS NULL)
                                          OR (resolution IS NOT NULL AND resolved_by_id IS NOT NULL AND resolved_at IS NOT NULL))
);

CREATE TABLE dbo.PerformancePlan (
    plan_id      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_PerformancePlan_id DEFAULT NEWID(),
    employee_id  UNIQUEIDENTIFIER NOT NULL,
    year         SMALLINT      NOT NULL,
    status       NVARCHAR(30)  NOT NULL CONSTRAINT DF_PerformancePlan_status DEFAULT 'draft',
    -- Client-set until guide §12 replaces it with the server-side FR-04 alignment gate.
    alignment_valid BIT        NULL,
    created_at   DATETIME2(3)  NOT NULL CONSTRAINT DF_PerformancePlan_created DEFAULT SYSUTCDATETIME(),
    updated_at   DATETIME2(3)  NOT NULL CONSTRAINT DF_PerformancePlan_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_PerformancePlan PRIMARY KEY (plan_id),
    CONSTRAINT UQ_PerformancePlan UNIQUE (employee_id, year),
    CONSTRAINT FK_PerformancePlan_employee FOREIGN KEY (employee_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_PerformancePlan_status CHECK (status IN ('draft','submitted','under_review','approved','revision_requested'))
);

CREATE TABLE dbo.Objective (
    objective_id               UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Objective_id DEFAULT NEWID(),
    plan_id                    UNIQUEIDENTIFIER NOT NULL,
    cost_centre_id             UNIQUEIDENTIFIER NOT NULL,
    title                      NVARCHAR(400)  NOT NULL,
    description                NVARCHAR(MAX)  NULL,
    kpi_target                 NVARCHAR(MAX)  NULL,
    weighting                  TINYINT        NOT NULL,
    eval_meeting_expectations  NVARCHAR(MAX)  NULL,
    eval_exceeds_expectations  NVARCHAR(MAX)  NULL,
    eval_outstanding           NVARCHAR(MAX)  NULL,
    approval_status            NVARCHAR(40)   NOT NULL CONSTRAINT DF_Objective_approval DEFAULT 'pending_line_manager_review',
    adjustment_note            NVARCHAR(MAX)  NULL,
    adjustment_by              NVARCHAR(20)   NULL,
    adjusted_title             NVARCHAR(400)  NULL,
    adjusted_kpi_target        NVARCHAR(MAX)  NULL,
    adjusted_weighting         TINYINT        NULL,
    adjusted_eval_meeting      NVARCHAR(MAX)  NULL,
    adjusted_eval_exceeds      NVARCHAR(MAX)  NULL,
    adjusted_eval_outstanding  NVARCHAR(MAX)  NULL,
    created_at                 DATETIME2(3)   NOT NULL CONSTRAINT DF_Objective_created DEFAULT SYSUTCDATETIME(),
    updated_at                 DATETIME2(3)   NOT NULL CONSTRAINT DF_Objective_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Objective PRIMARY KEY (objective_id),
    CONSTRAINT FK_Objective_plan FOREIGN KEY (plan_id) REFERENCES dbo.PerformancePlan (plan_id),
    CONSTRAINT FK_Objective_cc FOREIGN KEY (cost_centre_id) REFERENCES dbo.CostCentre (cost_centre_id),
    CONSTRAINT CK_Objective_weighting CHECK (weighting BETWEEN 0 AND 100),
    CONSTRAINT CK_Objective_adjusted_weighting CHECK (adjusted_weighting IS NULL OR adjusted_weighting BETWEEN 0 AND 100),
    CONSTRAINT CK_Objective_approval CHECK (approval_status IN (
        'pending_line_manager_review','pending_budget_owner_2_review','lm_adjustment_proposed',
        'bo2_adjustment_proposed','pending_employee_acknowledgment','approved',
        'rejected_by_line_manager','rejected_by_budget_owner_2')),
    CONSTRAINT CK_Objective_adjustment_by CHECK (adjustment_by IS NULL OR adjustment_by IN ('line_manager','budget_owner_2'))
);
CREATE INDEX IX_Objective_plan ON dbo.Objective (plan_id);
CREATE INDEX IX_Objective_cc ON dbo.Objective (cost_centre_id);

CREATE TABLE dbo.Feedback (
    feedback_id   UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Feedback_id DEFAULT NEWID(),
    objective_id  UNIQUEIDENTIFIER NOT NULL,
    author_id     UNIQUEIDENTIFIER NOT NULL,
    author_role   NVARCHAR(2)    NOT NULL,
    entry_text    NVARCHAR(MAX)  NOT NULL,
    created_at    DATETIME2(3)   NOT NULL CONSTRAINT DF_Feedback_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Feedback PRIMARY KEY (feedback_id),
    CONSTRAINT FK_Feedback_objective FOREIGN KEY (objective_id) REFERENCES dbo.Objective (objective_id),
    CONSTRAINT FK_Feedback_author FOREIGN KEY (author_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_Feedback_role CHECK (author_role IN ('LM','BO'))
);
CREATE INDEX IX_Feedback_objective ON dbo.Feedback (objective_id, created_at);

CREATE TABLE dbo.EvaluationGrade (
    grade_id      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_EvaluationGrade_id DEFAULT NEWID(),
    objective_id  UNIQUEIDENTIFIER NOT NULL,
    grader_id     UNIQUEIDENTIFIER NOT NULL,
    grader_role   NVARCHAR(2)    NOT NULL,
    grade         NVARCHAR(30)   NOT NULL,
    comments      NVARCHAR(MAX)  NULL,
    created_at    DATETIME2(3)   NOT NULL CONSTRAINT DF_EvaluationGrade_created DEFAULT SYSUTCDATETIME(),
    updated_at    DATETIME2(3)   NOT NULL CONSTRAINT DF_EvaluationGrade_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_EvaluationGrade PRIMARY KEY (grade_id),
    CONSTRAINT UQ_EvaluationGrade UNIQUE (objective_id, grader_role),
    CONSTRAINT FK_EvaluationGrade_objective FOREIGN KEY (objective_id) REFERENCES dbo.Objective (objective_id),
    CONSTRAINT FK_EvaluationGrade_grader FOREIGN KEY (grader_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_EvaluationGrade_role CHECK (grader_role IN ('LM','BO')),
    CONSTRAINT CK_EvaluationGrade_grade CHECK (grade IN ('Outstanding','Exceeds Expectations',
        'Meeting Expectations','Needs Improvement','Unsatisfactory'))
);

-- actor_oid is the Entra object ID, so an administrative actor with no Employee row is still attributable.
CREATE TABLE dbo.AuditLog (
    log_id             BIGINT IDENTITY(1,1) NOT NULL,
    occurred_at        DATETIME2(3)   NOT NULL CONSTRAINT DF_AuditLog_at DEFAULT SYSUTCDATETIME(),
    actor_oid          NVARCHAR(64)   NOT NULL,
    actor_employee_id  UNIQUEIDENTIFIER NULL,
    entity_type        NVARCHAR(40)   NOT NULL,
    entity_id          NVARCHAR(64)   NOT NULL,
    action             NVARCHAR(60)   NOT NULL,
    previous_state     NVARCHAR(MAX)  NULL,
    new_state          NVARCHAR(MAX)  NULL,
    CONSTRAINT PK_AuditLog PRIMARY KEY (log_id),
    CONSTRAINT FK_AuditLog_actor FOREIGN KEY (actor_employee_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_AuditLog_prev_json CHECK (previous_state IS NULL OR ISJSON(previous_state) = 1),
    CONSTRAINT CK_AuditLog_new_json CHECK (new_state IS NULL OR ISJSON(new_state) = 1)
);
CREATE INDEX IX_AuditLog_entity ON dbo.AuditLog (entity_type, entity_id, occurred_at);
GO

-- Nearest active line manager per employee: walks up past inactive or on-leave managers (FR-26).
CREATE VIEW dbo.vw_EmployeeActiveLineManager AS
WITH chain AS (
    SELECT e.employee_id AS start_id, lm.employee_id AS manager_id, lm.line_manager_id AS next_id,
           lm.status AS manager_status, 1 AS depth
    FROM dbo.Employee e
    JOIN dbo.Employee lm ON lm.employee_id = e.line_manager_id
    UNION ALL
    SELECT c.start_id, nxt.employee_id, nxt.line_manager_id, nxt.status, c.depth + 1
    FROM chain c
    JOIN dbo.Employee nxt ON nxt.employee_id = c.next_id
    WHERE c.manager_status <> 'active' AND c.depth < 20 AND nxt.employee_id <> c.start_id
)
SELECT c.start_id AS employee_id, c.manager_id AS active_line_manager_id
FROM chain c
WHERE c.manager_status = 'active'
  AND c.depth = (SELECT MIN(c2.depth) FROM chain c2 WHERE c2.start_id = c.start_id AND c2.manager_status = 'active');
GO

-- Defence in depth behind the DENY in 002: blocks UPDATE/DELETE even for principals the DENY does not reach.
CREATE TRIGGER dbo.TR_AuditLog_AppendOnly ON dbo.AuditLog
INSTEAD OF UPDATE, DELETE
AS
BEGIN
    THROW 51000, 'AuditLog is append-only.', 1;
END;
GO

CREATE TRIGGER dbo.TR_Employee_NoDelete ON dbo.Employee
INSTEAD OF DELETE
AS
BEGIN
    THROW 51001, 'Employee rows are deactivated, never deleted.', 1;
END;
GO
