-- Decision 30: Finance runs the month (opens it, extends it, exports it) through a delegated capability
-- inside the general user role, as decision 26 did for the forecast upload.

ALTER TABLE dbo.EmployeeCapability DROP CONSTRAINT CK_EmployeeCapability_capability;
ALTER TABLE dbo.EmployeeCapability ADD CONSTRAINT CK_EmployeeCapability_capability
    CHECK (capability IN ('forecast_upload', 'month_end'));
GO
