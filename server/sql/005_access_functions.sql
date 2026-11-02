-- Ownership-chain primitives for server-side enforcement (guide §9, Build Decision Register decision 22).

-- Everyone below @manager_id in the line-manager tree, direct and indirect (FR-25).
CREATE FUNCTION dbo.fn_ReportingChain (@manager_id UNIQUEIDENTIFIER)
RETURNS TABLE
AS RETURN
WITH chain AS (
    SELECT e.employee_id, 1 AS depth
    FROM dbo.Employee e
    WHERE e.line_manager_id = @manager_id AND e.employee_id <> @manager_id
    UNION ALL
    SELECT e.employee_id, c.depth + 1
    FROM dbo.Employee e
    JOIN chain c ON e.line_manager_id = c.employee_id
    WHERE c.depth < 20 AND e.employee_id <> @manager_id
)
SELECT DISTINCT employee_id FROM chain;
GO

-- Cost centres where @employee_id is budget owner 1 or 2.
CREATE FUNCTION dbo.fn_BudgetOwnerCostCentres (@employee_id UNIQUEIDENTIFIER)
RETURNS TABLE
AS RETURN
SELECT cost_centre_id FROM dbo.CostCentre WHERE bo1_id = @employee_id OR bo2_id = @employee_id;
GO

GRANT SELECT ON dbo.fn_ReportingChain TO epmt_app;
GRANT SELECT ON dbo.fn_BudgetOwnerCostCentres TO epmt_app;
GO
