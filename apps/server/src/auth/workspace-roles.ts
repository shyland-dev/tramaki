import { createAccessControl } from 'better-auth/plugins/access';
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access';

// Permissões dos endpoints do plugin organization (workspace, membros, convites) por papel do Tramaki.
// As permissões de domínio (Staging, Produção, promoção) ficam em @tramaki/shared (can()).
export const workspaceAc = createAccessControl(defaultStatements);

export const workspaceRoles = {
  owner: workspaceAc.newRole(ownerAc.statements),
  admin: workspaceAc.newRole(adminAc.statements),
  reviewer: workspaceAc.newRole(memberAc.statements),
  editor: workspaceAc.newRole(memberAc.statements),
  viewer: workspaceAc.newRole(memberAc.statements),
};
