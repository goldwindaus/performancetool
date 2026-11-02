#!/usr/bin/env bash
# Dev only (Build Decision Register decision 38): move James Hanlon and Sesame Cai from EPMT.Admin to
# EPMT.User on the dev registration "4.5 EPMT (dev)", so they test as general users, as they will be in
# production (decision 21, checklist section B). Bryan Sun and Bobby Xu keep EPMT.Admin.
# Each person's EPMT.User assignment is added before their EPMT.Admin one is removed, so access never lapses.
# Run in Git Bash as Bryan Sun (az login). Changes take effect at the person's next sign-in.
set -euo pipefail
export MSYS_NO_PATHCONV=1

SP=3cae7cc5-a768-4ab9-9a2a-7aea91d4b033          # enterprise app "4.5 EPMT (dev)"
ROLE_USER=09f7c424-0a39-420c-9e01-632bead13abd   # EPMT.User
GRAPH=https://graph.microsoft.com/v1.0/servicePrincipals/$SP/appRoleAssignedTo

move_to_user() {
  local name=$1 principal=$2 admin_assignment=$3
  az rest --method POST --url "$GRAPH" --headers Content-Type=application/json \
    --body "{\"principalId\":\"$principal\",\"resourceId\":\"$SP\",\"appRoleId\":\"$ROLE_USER\"}" -o none
  az rest --method DELETE --url "$GRAPH/$admin_assignment" -o none
  echo "$name: EPMT.User added, EPMT.Admin removed"
}

move_to_user "James Hanlon" 95721e71-8530-4cbf-bc4c-7645e9837cea cR5ylTCFv0y8THZF6YN86qCGg1gv_6FOiGso4K4tCQg
move_to_user "Sesame Cai"   2be46f1d-4252-453f-965b-ca605e85e6a5 HW_kK1JCP0WWW8pgXoXmpaciwOWvjxBBj18nO-Hyaxs

az rest --method GET --url "$GRAPH" --query "value[].{who:principalDisplayName,role:appRoleId}" -o table
