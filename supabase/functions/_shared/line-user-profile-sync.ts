import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CodedError } from "./coded-error.ts";
import { EDGE_ERROR_FRIEND_REQUIRED } from "./error-codes.ts";

const LINE_DISPLAY_NAME_MAX = 100;
const PICTURE_URL_MAX = 2048;

export type LineUserProfileRow = {
  line_user_id: string;
  line_display_name: string | null;
  picture_url: string | null;
  name: string | null;
  channel_id: string | null;
};

async function resolveChannelIdIfMissing(
  supabase: SupabaseClient,
  lineUserId: string,
  currentChannelId: string | null
): Promise<string | null> {
  if (currentChannelId) return currentChannelId;

  const { data: user, error: userError } = await supabase
    .from("line_users")
    .select("channel_id")
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (userError) {
    throw new Error(`Failed to load line_users: ${userError.message}`);
  }
  if (user?.channel_id) return user.channel_id;

  const { data: channels, error: listError } = await supabase
    .from("line_channels")
    .select("channel_id")
    .limit(2);
  if (listError) {
    throw new Error(`Failed to list line_channels: ${listError.message}`);
  }
  if (channels?.length === 1 && channels[0]?.channel_id) {
    return channels[0].channel_id;
  }
  return null;
}

function normalizeLiffDisplayName(value: unknown): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (trimmed.length > LINE_DISPLAY_NAME_MAX) {
    throw new Error(`line_display_name must be <= ${LINE_DISPLAY_NAME_MAX} characters`);
  }
  return trimmed;
}

function normalizePictureUrl(value: unknown): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (trimmed.length > PICTURE_URL_MAX) {
    throw new Error(`picture_url is too long`);
  }
  return trimmed;
}

/**
 * LIFF getProfile 由来の値で line_users を更新する。
 * line_display_name と picture_url は非空の取得値があるたびに上書きする。
 * 未送信・空値では既存値を消さない。
 */
export async function syncLineUserProfile(
  supabase: SupabaseClient,
  lineUserId: string,
  liffProfile?: { line_display_name?: unknown; picture_url?: unknown }
): Promise<LineUserProfileRow> {
  const { data: existing, error: loadError } = await supabase
    .from("line_users")
    .select("line_user_id, line_display_name, picture_url, name, channel_id, is_friend")
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (loadError) {
    throw new Error(`Failed to load line_users: ${loadError.message}`);
  }
  if (!existing?.is_friend) {
    throw new CodedError(EDGE_ERROR_FRIEND_REQUIRED, { status: 403 });
  }

  const updates: Record<string, string> = {};

  const channelId = await resolveChannelIdIfMissing(supabase, lineUserId, existing.channel_id);
  if (channelId && channelId !== existing.channel_id) {
    updates.channel_id = channelId;
  }

  if (liffProfile?.line_display_name != null) {
    const displayName = normalizeLiffDisplayName(liffProfile.line_display_name);
    if (displayName && displayName !== existing.line_display_name?.trim()) {
      updates.line_display_name = displayName;
    }
  }

  if (liffProfile?.picture_url != null) {
    const pictureUrl = normalizePictureUrl(liffProfile.picture_url);
    if (pictureUrl && pictureUrl !== existing.picture_url?.trim()) {
      updates.picture_url = pictureUrl;
    }
  }

  if (Object.keys(updates).length > 0) {
    const { error: updateError } = await supabase
      .from("line_users")
      .update(updates)
      .eq("line_user_id", lineUserId);
    if (updateError) {
      throw new Error(`Failed to update line_users: ${updateError.message}`);
    }
  }

  return {
    line_user_id: lineUserId,
    line_display_name: updates.line_display_name ?? existing.line_display_name,
    picture_url: updates.picture_url ?? existing.picture_url,
    name: existing.name,
    channel_id: updates.channel_id ?? existing.channel_id
  };
}
