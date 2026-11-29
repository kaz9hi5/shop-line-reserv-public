import {
  adminErrorMessage,
  normalizeAdminErrorCode,
  presentAdminError
} from "./admin-errors";
import { EDGE_ERROR_INVITE_UNEXPECTED } from "./edge-errors";

/** Edge Function `admin-invite-issue` のコードを管理画面の文言にする。文言が無ければ null。 */
export function formatAdminInviteIssueError(code: string | undefined): string | null {
  const normalized = normalizeAdminErrorCode(code) ?? (code ? code : EDGE_ERROR_INVITE_UNEXPECTED);
  return presentAdminError(normalized);
}
