-- Application database role (P2-B §7.2, guide §7.4, §10.3). Run after 001 as the Entra administrator.
-- The App Service managed identity is added to this role by 004_app_user.sql, per environment.

CREATE ROLE epmt_app;
GO

GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.CostCentre      TO epmt_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.FteAllocation   TO epmt_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.FteActual       TO epmt_app;
GRANT SELECT, INSERT, UPDATE         ON dbo.DisputeLog      TO epmt_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.PerformancePlan TO epmt_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dbo.Objective       TO epmt_app;
GRANT SELECT, INSERT, DELETE         ON dbo.Feedback        TO epmt_app;
GRANT SELECT, INSERT, UPDATE         ON dbo.EvaluationGrade TO epmt_app;
GRANT SELECT, INSERT, UPDATE         ON dbo.ReferenceValue  TO epmt_app;

GRANT SELECT, INSERT, UPDATE ON dbo.Employee TO epmt_app;
DENY  DELETE                 ON dbo.Employee TO epmt_app;

GRANT SELECT ON dbo.vw_EmployeeActiveLineManager TO epmt_app;

GRANT SELECT, INSERT ON dbo.AuditLog TO epmt_app;
DENY  UPDATE, DELETE ON dbo.AuditLog TO epmt_app;
GO
