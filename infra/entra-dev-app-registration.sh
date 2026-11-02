#!/usr/bin/env bash
# Entra app registration for the 4.5 EPMT dev environment (guide §8.1, §8.4, §8.6).
# Run from Git Bash, signed in with `az login` as the person who will own the registration.
# Creates one single-tenant registration that is both the SPA client and the API:
#   - app roles EPMT.User and EPMT.Admin (the two role categories, SR-9)
#   - delegated scope api://<appId>/access_as_user, v2 access tokens
#   - SPA redirect URIs for the dev site and local Vite
#   - the app pre-authorises itself (no consent prompt for its own scope) and, in dev only,
#     the Azure CLI, so build smoke tests can obtain a token with `az account get-access-token`
#   - "assignment required" on, so only explicitly assigned users can sign in (SR-10)
#   - the signed-in user assigned EPMT.Admin
set -euo pipefail

NAME="4.5 EPMT (dev)"
DEV_URL="https://app-gwa-epmt-dev.azurewebsites.net"
AZURE_CLI_APP_ID="04b07795-8ddb-461a-bbee-02f9e1bf7b46"
GRAPH="https://graph.microsoft.com/v1.0"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
uuid() { node -e "process.stdout.write(require('crypto').randomUUID())"; }

ROLE_USER_ID=$(uuid); ROLE_ADMIN_ID=$(uuid); SCOPE_ID=$(uuid)

if [ -n "$(az ad app list --display-name "$NAME" --query '[].appId' -o tsv)" ]; then
  echo "An app registration named '$NAME' already exists; stopping." >&2; exit 1
fi

cat > "$WORK/roles.json" <<EOF
[
  {"id":"$ROLE_USER_ID","value":"EPMT.User","displayName":"EPMT user","isEnabled":true,"allowedMemberTypes":["User"],
   "description":"General user: employee, line manager or budget owner. Record access is governed by the ownership chain."},
  {"id":"$ROLE_ADMIN_ID","value":"EPMT.Admin","displayName":"EPMT administrator","isEnabled":true,"allowedMemberTypes":["User"],
   "description":"Administrative user: master data, cost centre register and role assignment."}
]
EOF

APP_ID=$(az ad app create --display-name "$NAME" --sign-in-audience AzureADMyOrg --app-roles @"$WORK/roles.json" --query appId -o tsv)
OBJ_ID=$(az ad app show --id "$APP_ID" --query id -o tsv)
echo "Created app registration $APP_ID"

cat > "$WORK/scope.json" <<EOF
{
  "identifierUris": ["api://$APP_ID"],
  "spa": {"redirectUris": ["$DEV_URL", "http://localhost:5173"]},
  "api": {
    "requestedAccessTokenVersion": 2,
    "oauth2PermissionScopes": [{
      "id": "$SCOPE_ID", "value": "access_as_user", "type": "User", "isEnabled": true,
      "adminConsentDisplayName": "Use 4.5 EPMT as the signed-in user",
      "adminConsentDescription": "Allows the 4.5 EPMT web app to call its API on behalf of the signed-in user.",
      "userConsentDisplayName": "Use 4.5 EPMT as you",
      "userConsentDescription": "Allows the 4.5 EPMT web app to call its API on your behalf."
    }]
  }
}
EOF
az rest --method PATCH --uri "$GRAPH/applications/$OBJ_ID" --headers "Content-Type=application/json" --body @"$WORK/scope.json"

# Pre-authorisation can only reference a scope that already exists, so it is a second PATCH.
cat > "$WORK/preauth.json" <<EOF
{
  "api": {
    "requestedAccessTokenVersion": 2,
    "oauth2PermissionScopes": [{
      "id": "$SCOPE_ID", "value": "access_as_user", "type": "User", "isEnabled": true,
      "adminConsentDisplayName": "Use 4.5 EPMT as the signed-in user",
      "adminConsentDescription": "Allows the 4.5 EPMT web app to call its API on behalf of the signed-in user.",
      "userConsentDisplayName": "Use 4.5 EPMT as you",
      "userConsentDescription": "Allows the 4.5 EPMT web app to call its API on your behalf."
    }],
    "preAuthorizedApplications": [
      {"appId": "$APP_ID", "delegatedPermissionIds": ["$SCOPE_ID"]},
      {"appId": "$AZURE_CLI_APP_ID", "delegatedPermissionIds": ["$SCOPE_ID"]}
    ]
  }
}
EOF
az rest --method PATCH --uri "$GRAPH/applications/$OBJ_ID" --headers "Content-Type=application/json" --body @"$WORK/preauth.json"

SP_ID=$(az ad sp create --id "$APP_ID" --query id -o tsv)
echo '{"appRoleAssignmentRequired": true}' > "$WORK/sp.json"
az rest --method PATCH --uri "$GRAPH/servicePrincipals/$SP_ID" --headers "Content-Type=application/json" --body @"$WORK/sp.json"

ME=$(az ad signed-in-user show --query id -o tsv)
cat > "$WORK/assign.json" <<EOF
{"principalId": "$ME", "resourceId": "$SP_ID", "appRoleId": "$ROLE_ADMIN_ID"}
EOF
az rest --method POST --uri "$GRAPH/servicePrincipals/$SP_ID/appRoleAssignedTo" --headers "Content-Type=application/json" --body @"$WORK/assign.json" -o none

echo
echo "Done."
echo "  Client (application) ID : $APP_ID"
echo "  Enterprise app object ID: $SP_ID"
echo "  EPMT.User role ID       : $ROLE_USER_ID"
echo "  EPMT.Admin role ID      : $ROLE_ADMIN_ID"
echo "Paste the client ID back to Claude to configure and deploy the dev app."
