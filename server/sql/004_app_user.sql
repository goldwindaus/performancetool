-- Per environment: add that environment's App Service managed identity to epmt_app.
-- Run as the Entra administrator, replacing the identity name (id-epmt-dev / id-epmt-test / id-epmt-prod).

CREATE USER [id-epmt-dev] FROM EXTERNAL PROVIDER;
ALTER ROLE epmt_app ADD MEMBER [id-epmt-dev];
GO
