-- Stage 6 schema (guide §11; Build Decision Register decisions 23, 25, 26 and 27).
-- Submission periods, the Finance forecast-upload capability, who decided an actual, and the
-- monthly-actual approver per employee. The forecast takes no approval [PCR-FIN-03 · APPROVED 2026-10-28].
-- Run once per environment as the Entra administrator, after 001 to 006.

-- §11.4: a month is open for entry once an administrator opens it, after the FTE list is updated from
-- that month's payroll (around the 16th to 18th), and closes at the end of closes_on (the 25th by default).
CREATE TABLE dbo.SubmissionPeriod (
    year                  SMALLINT      NOT NULL,
    month                 TINYINT       NOT NULL,
    closes_on             DATE          NOT NULL,
    opened_at             DATETIME2(3)  NOT NULL CONSTRAINT DF_SubmissionPeriod_opened DEFAULT SYSUTCDATETIME(),
    opened_by_oid         NVARCHAR(64)  NOT NULL,
    updated_at            DATETIME2(3)  NOT NULL CONSTRAINT DF_SubmissionPeriod_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_SubmissionPeriod PRIMARY KEY (year, month),
    CONSTRAINT CK_SubmissionPeriod_month CHECK (month BETWEEN 1 AND 12)
);

-- Decision 26: delegated capabilities inside the general user role (SR-9 keeps two sign-in roles).
-- Granted and revoked by an administrator; both are written to AuditLog.
CREATE TABLE dbo.EmployeeCapability (
    employee_id     UNIQUEIDENTIFIER NOT NULL,
    capability      NVARCHAR(40)     NOT NULL,
    granted_at      DATETIME2(3)     NOT NULL CONSTRAINT DF_EmployeeCapability_granted DEFAULT SYSUTCDATETIME(),
    granted_by_oid  NVARCHAR(64)     NOT NULL,
    CONSTRAINT PK_EmployeeCapability PRIMARY KEY (employee_id, capability),
    CONSTRAINT FK_EmployeeCapability_employee FOREIGN KEY (employee_id) REFERENCES dbo.Employee (employee_id),
    CONSTRAINT CK_EmployeeCapability_capability CHECK (capability IN ('forecast_upload'))
);

ALTER TABLE dbo.FteActual ADD
    decided_by_id  UNIQUEIDENTIFIER NULL CONSTRAINT FK_FteActual_decided_by REFERENCES dbo.Employee (employee_id),
    decided_at     DATETIME2(3)     NULL;

GO

-- §11.2 [PCR-FIN-01 #5 · APPROVED 2026-10-28]: the monthly actuals of an employee are approved by the
-- head of their department. A head's own actuals go to their nearest active line manager (decision 27).
-- An inactive head, or a head with no active manager over them, leaves no approver.
CREATE VIEW dbo.vw_EmployeeActualApprover AS
SELECT e.employee_id,
       CASE WHEN d.head_employee_id IS NULL THEN NULL
            WHEN d.head_employee_id = e.employee_id THEN lm.active_line_manager_id
            WHEN h.status = 'inactive' THEN NULL
            ELSE d.head_employee_id END AS approver_id
FROM dbo.Employee e
JOIN dbo.Department d ON d.code = e.department
LEFT JOIN dbo.Employee h ON h.employee_id = d.head_employee_id
LEFT JOIN dbo.vw_EmployeeActiveLineManager lm ON lm.employee_id = e.employee_id;
GO

GRANT SELECT, INSERT, UPDATE ON dbo.SubmissionPeriod   TO epmt_app;
GRANT SELECT, INSERT, DELETE ON dbo.EmployeeCapability TO epmt_app;
GRANT SELECT ON dbo.vw_EmployeeActualApprover TO epmt_app;
GO
