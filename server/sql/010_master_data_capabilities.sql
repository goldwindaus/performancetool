-- Decision 32: Finance maintains the cost centre register and HR maintains employee records through
-- delegated capabilities inside the general user role, as decisions 26 and 30 did for Finance's month.

ALTER TABLE dbo.EmployeeCapability DROP CONSTRAINT CK_EmployeeCapability_capability;
ALTER TABLE dbo.EmployeeCapability ADD CONSTRAINT CK_EmployeeCapability_capability
    CHECK (capability IN ('forecast_upload', 'month_end', 'cost_centre_register', 'employee_records'));
GO
