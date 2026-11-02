-- [PCR-FIN-03 · APPROVED 2026-10-28]: the forecast takes no Budget Owner approval or dispute.
-- Removes the allocation-approval columns that an earlier copy of 007 added in dev. On an environment
-- built from the current 007 they do not exist and this script changes nothing.

IF COL_LENGTH('dbo.FteAllocation', 'approved_by_id') IS NOT NULL
BEGIN
    ALTER TABLE dbo.FteAllocation DROP CONSTRAINT FK_FteAllocation_approved_by;
    ALTER TABLE dbo.FteAllocation DROP COLUMN approved_by_id, approved_at;
END;

IF COL_LENGTH('dbo.DisputeLog', 'resolution_note') IS NOT NULL
    ALTER TABLE dbo.DisputeLog DROP COLUMN resolution_note;
GO
