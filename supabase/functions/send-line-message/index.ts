import { corsHeaders } from "../_shared/cors.ts";
import { type LineMessage } from "../_shared/line.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const RESERVATION_CHANGE_BUTTON_LABEL = "予約を変更";
const RESERVATION_CANCEL_BUTTON_LABEL = "予約をキャンセル";

/**
 * 変更・キャンセルを LIFF ブラウザで開く。
 * Endpoint URL が `{WEB_APP_URL}/reserve` のとき、追加パス `/{id}/cancel|change` がページ URL になる。
 * `RESERVE_LIFF_ID` が無いときは `{WEB_APP_URL}/reserve/...` を使う。
 */
function buildReserveActionUrl(
  action: "cancel" | "change",
  reservationId: string,
  lineUserId: string,
  cancelToken: string | null
): string {
  const params = new URLSearchParams();
  if (cancelToken) params.set("token", cancelToken);
  params.set("line_user_id", lineUserId);
  const path = `${reservationId}/${action}?${params.toString()}`;

  const liffId = Deno.env.get("RESERVE_LIFF_ID")?.trim() ?? "";
  if (liffId && !liffId.includes("/") && !liffId.includes(" ")) {
    return `https://liff.line.me/${liffId}/${path}`;
  }

  const baseUrl = (Deno.env.get("WEB_APP_URL") || "https://your-app.vercel.app").replace(/\/$/, "");
  console.warn("RESERVE_LIFF_ID is unset. Reservation action URL uses WEB_APP_URL.");
  return `${baseUrl}/reserve/${path}`;
}

/** テンプレート1は変更・キャンセルボタンを固定で付ける。本文と altText は保存値を使う */
function ensureTemplate1Buttons(messageJson: { messages: LineMessage[] }): { messages: LineMessage[] } {
  const message = messageJson.messages[0];
  if (!message) {
    throw new Error("Template sort_order=1 has no message");
  }
  const text = message.type === "text" ? message.text : message.template.text;
  const emojis = message.type === "text" ? message.emojis : message.template.emojis;
  const altText = message.type === "template" && message.altText.trim() ? message.altText : "予約確定";
  return {
    messages: [
      {
        type: "template",
        altText,
        template: {
          type: "buttons",
          text,
          ...(emojis && emojis.length > 0 ? { emojis } : {}),
          actions: [
            { type: "uri", label: RESERVATION_CHANGE_BUTTON_LABEL, uri: "{change_url}" },
            { type: "uri", label: RESERVATION_CANCEL_BUTTON_LABEL, uri: "{cancel_url}" },
          ],
        },
      },
    ],
  };
}

function replaceVariables(
  messages: LineMessage[],
  variables: Record<string, string>
): LineMessage[] {
  return messages.map((message) => {
    if (message.type === "text") {
      let text = message.text;
      // Replace all variables
      Object.entries(variables).forEach(([key, value]) => {
        text = text.replace(new RegExp(`\\{${key}\\}`, "g"), value);
      });
      return { ...message, text };
    } else if (message.type === "template") {
      // Replace variables in template.text
      let templateText = message.template.text;
      Object.entries(variables).forEach(([key, value]) => {
        templateText = templateText.replace(new RegExp(`\\{${key}\\}`, "g"), value);
      });

      // Replace variables in actions URIs (buttons型に対応)
      const actions = message.template.actions.map((action) => {
        if (action.type === "uri" && action.uri) {
          let uri = action.uri;
          Object.entries(variables).forEach(([key, value]) => {
            uri = uri.replace(new RegExp(`\\{${key}\\}`, "g"), value);
          });
          return { ...action, uri };
        }
        // postback型の場合はdataを置換
        if (action.type === "postback" && action.data) {
          let data = action.data;
          Object.entries(variables).forEach(([key, value]) => {
            data = data.replace(new RegExp(`\\{${key}\\}`, "g"), value);
          });
          return { ...action, data };
        }
        return action;
      });

      // Replace variables in altText
      let altText = message.altText;
      Object.entries(variables).forEach(([key, value]) => {
        altText = altText.replace(new RegExp(`\\{${key}\\}`, "g"), value);
      });

      // Update emoji indices after variable replacement
      // The $ markers in templateText indicate emoji positions
      // We need to map them to the correct positions after variable replacement
      let emojis = message.template.emojis;
      if (emojis && emojis.length > 0) {
        // Sort emojis by original index
        const sortedEmojis = [...emojis].sort((a, b) => a.index - b.index);
        const originalText = message.template.text;

        // Find all $ markers in the replaced text and map them to emojis
        const newEmojis: Array<{ index: number; productId: string; emojiId: string }> = [];
        let emojiIndex = 0;

        // Process the replaced text to find $ markers
        for (let i = 0; i < templateText.length; i++) {
          if (templateText[i] === "$") {
            // Find corresponding emoji from original text
            if (emojiIndex < sortedEmojis.length) {
              // Count characters before this emoji in original text
              const originalEmoji = sortedEmojis[emojiIndex];
              const beforeOriginal = originalText.substring(0, originalEmoji.index);

              // Replace variables in beforeOriginal to get the length in new text
              let beforeNew = beforeOriginal;
              Object.entries(variables).forEach(([key, value]) => {
                beforeNew = beforeNew.replace(new RegExp(`\\{${key}\\}`, "g"), value);
              });

              // The $ marker position should match the calculated position
              // Use current position (i) as the new index
              newEmojis.push({
                index: i,
                productId: originalEmoji.productId,
                emojiId: originalEmoji.emojiId,
              });
              emojiIndex++;
            }
          }
        }

        emojis = newEmojis.length > 0 ? newEmojis : undefined;

        // Remove $ markers from text
        templateText = templateText.replace(/\$/g, "");
      }

      // buttons型に対応
      if (message.template.type === "buttons") {
        return {
          ...message,
          altText,
          template: {
            ...message.template,
            text: templateText,
            emojis,
            actions,
          },
        };
      }
    }
    return message;
  });
}

type RequestBody = {
  reservation_id?: string;
  to?: string; // LINE user ID
  messages?: Array<{
    type: "text";
    text: string;
  }>;
};

async function resolveChannelAccessTokenByLineUser(
  supabase: ReturnType<typeof createClient>,
  lineUserId: string
): Promise<string> {
  const { data: user, error: userError } = await supabase
    .from("line_users")
    .select("channel_id")
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (userError) {
    throw new Error(`Failed to resolve LINE user channel: ${userError.message}`);
  }

  if (!user?.channel_id) {
    throw new Error(`LINE channel is not registered for line_user_id=${lineUserId}`);
  }

  const { data: channel, error: channelError } = await supabase
    .from("line_channels")
    .select("channel_access_token")
    .eq("channel_id", user.channel_id)
    .maybeSingle();
  if (channelError) {
    throw new Error(`Failed to resolve LINE channel: ${channelError.message}`);
  }
  if (!channel?.channel_access_token) {
    throw new Error(`LINE channel access token not found for channel_id=${user.channel_id}`);
  }
  return channel.channel_access_token;
}

async function pushLineMessage(
  channelAccessToken: string,
  to: string,
  messages: LineMessage[]
): Promise<Response> {
  return await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${channelAccessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ to, messages })
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    // Support multiple webhook shapes:
    // - Custom JSON body: { "reservation_id": "..." }
    // - Supabase Database Webhooks default body: { record: { id: "..." }, ... }
    // - URL query param: ?reservation_id=...
    const url = new URL(req.url);
    const reservationIdFromQuery = url.searchParams.get("reservation_id")?.trim();

    const payload = (await req.json()) as Partial<RequestBody> & {
      record?: { id?: string };
      new?: { id?: string }; // some systems use "new"
    };

    const reservationId =
      payload.reservation_id?.trim() ||
      payload.record?.id?.trim() ||
      payload.new?.id?.trim() ||
      reservationIdFromQuery;

    const to = payload.to?.trim();
    const messages = payload.messages;

    // If reservation_id is provided, fetch reservation and build message
    if (reservationId) {
      const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
      const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      if (!supabaseUrl || !supabaseServiceKey) {
        throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
      }

      const supabase = createClient(supabaseUrl, supabaseServiceKey);

      // Fetch reservation (including cancelled ones for cancel completion message)
      const { data: reservation, error: reservationError } = await supabase
        .from("reservations")
        .select(`
          id,
          user_name,
          line_display_name,
          line_user_id,
          start_at,
          created_at,
          arrived_at,
          deleted_at,
          cancel_token,
          replaces_reservation_id,
          replaced_by_reservation_id,
          treatment_name_snapshot,
          treatment_duration_minutes_snapshot,
          treatment_quantity_snapshot,
          treatment_price_yen_snapshot
        `)
        .eq("id", reservationId)
        .single();

      if (reservationError || !reservation) {
        throw new Error(`Reservation not found: ${reservationError?.message || "not found"}`);
      }

      // Skip sending message if this is an arrival confirmation update
      // (arrived_at was just set and created_at is older than arrived_at)
      // This prevents sending reservation confirmation messages when marking as arrived
      if (reservation.arrived_at && reservation.created_at) {
        const createdAt = new Date(reservation.created_at);
        const arrivedAt = new Date(reservation.arrived_at);
        // If arrived_at is set and is after created_at, this is likely an arrival confirmation
        // Only send message if arrived_at was set at the same time as creation (within 1 second)
        const timeDiff = arrivedAt.getTime() - createdAt.getTime();
        if (timeDiff > 1000) {
          // More than 1 second difference means this is an arrival confirmation, not a new reservation
          console.log(`Skipping message send for reservation ${reservationId}: arrival confirmation update`);
          return new Response(JSON.stringify({ ok: true, skipped: true, reason: "arrival_confirmation" }), {
            status: 200,
            headers: { ...corsHeaders, "content-type": "application/json" }
          });
        }
      }

      // 予約変更で置き換えられた元予約は、キャンセル完了を送らない
      if (reservation.deleted_at && reservation.replaced_by_reservation_id) {
        console.log(`Skipping cancel message for reservation ${reservationId}: replaced by change`);
        return new Response(JSON.stringify({ ok: true, skipped: true, reason: "changed" }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      // 変更完了はテンプレート1だけ。新規予約の確定は有効なテンプレート1、無ければテンプレート2
      const forceChangeTemplate = !reservation.deleted_at && Boolean(reservation.replaces_reservation_id);
      const templateSortOrder = reservation.deleted_at ? 3 : 1;

      // Fetch active message template for the determined sort_order
      // Try sort_order=1 first, then fallback to sort_order=2 if not found
      let template = null;
      let templateError = null;
      let sendingSortOrder: 1 | 2 | 3 | null = null;

      if (templateSortOrder === 1) {
        // Try sort_order=1 first
        let templateQuery = supabase
          .from("line_message_templates")
          .select("message_json")
          .eq("sort_order", 1)
          .limit(1);
        if (!forceChangeTemplate) {
          templateQuery = templateQuery.eq("is_active", true);
        }
        const { data: template1, error: error1 } = await templateQuery;

        if (error1) {
          console.error("Error fetching sort_order=1 template:", error1);
          templateError = error1;
        } else if (template1 && template1.length > 0) {
          template = template1[0];
          sendingSortOrder = 1;
        } else if (forceChangeTemplate) {
          templateError = new Error("Template sort_order=1 was not found for reservation change");
        } else {
          // Fallback to sort_order=2
          console.log("sort_order=1 template not found, trying sort_order=2");
          const { data: template2, error: error2 } = await supabase
            .from("line_message_templates")
            .select("message_json")
            .eq("is_active", true)
            .eq("sort_order", 2)
            .limit(1);

          if (error2) {
            console.error("Error fetching sort_order=2 template:", error2);
            templateError = error2;
          } else if (template2 && template2.length > 0) {
            template = template2[0];
            sendingSortOrder = 2;
          } else {
            templateError = new Error("No active template found for sort_order=1 or 2");
          }
        }
      } else {
        // For cancel completion (sort_order=3), only try sort_order=3
        const { data: template3, error: error3 } = await supabase
          .from("line_message_templates")
          .select("message_json")
          .eq("is_active", true)
          .eq("sort_order", 3)
          .limit(1);

        if (error3) {
          console.error("Error fetching sort_order=3 template:", error3);
          templateError = error3;
        } else if (template3 && template3.length > 0) {
          template = template3[0];
          sendingSortOrder = 3;
        } else {
          templateError = new Error("No active template found for sort_order=3");
        }
      }

      if (templateError || !template) {
        const errorMsg = templateError instanceof Error ? templateError.message : (templateError?.message || "not found");
        throw new Error(`Active template not found for sort_order=${templateSortOrder}: ${errorMsg}`);
      }

      // Prepare variables for replacement (JST)
      const startDate = new Date(reservation.start_at);
      const jstParts = new Intl.DateTimeFormat("ja-JP", {
        timeZone: "Asia/Tokyo",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).formatToParts(startDate);
      const getPart = (type: Intl.DateTimeFormatPartTypes) =>
        jstParts.find((part) => part.type === type)?.value ?? "";
      const month = getPart("month");
      const day = getPart("day");
      const hour = getPart("hour");
      const minute = getPart("minute");

      const dateStr = `${month}月${day}日`;
      const timeStr = `${hour}:${minute}`;

      // Variables for message replacement
      // For cancel completion messages, cancel_url and change_url are not needed
      const variables: Record<string, string> = {
        user_name: reservation.user_name,
        line_display_name: reservation.line_display_name || reservation.user_name,
        reservation_date: dateStr,
        reservation_date_md: dateStr,
        reservation_time: timeStr,
        treatment_name: reservation.treatment_name_snapshot,
        treatment_quantity: reservation.treatment_quantity_snapshot || "",
        treatment_duration: reservation.treatment_duration_minutes_snapshot.toString(),
        treatment_price: reservation.treatment_price_yen_snapshot.toLocaleString("ja-JP"),
      };

      // Only add URLs for reservation confirmation messages (not for cancel completion)
      if (!reservation.deleted_at) {
        if (reservation.cancel_token) {
          variables.cancel_url = buildReserveActionUrl(
            "cancel",
            reservation.id,
            reservation.line_user_id,
            reservation.cancel_token
          );
          variables.change_url = buildReserveActionUrl(
            "change",
            reservation.id,
            reservation.line_user_id,
            reservation.cancel_token
          );
        } else {
          // cancel_tokenがNULLの場合はエラーログを出力（本来は生成されるはず）
          console.warn(`Reservation ${reservation.id} has no cancel_token, cannot generate cancel/change URL`);
          variables.change_url = buildReserveActionUrl(
            "change",
            reservation.id,
            reservation.line_user_id,
            null
          );
        }
      }

      // Replace variables in messages
      const sourceJson = sendingSortOrder === 1
        ? ensureTemplate1Buttons(template.message_json)
        : template.message_json;
      const messages = replaceVariables(sourceJson.messages, variables);

      const channelAccessToken = await resolveChannelAccessTokenByLineUser(supabase, reservation.line_user_id);
      const lineResponse = await pushLineMessage(channelAccessToken, reservation.line_user_id, messages);
      if (!lineResponse.ok) {
        const bodyText = await lineResponse.text();
        throw new Error(`LINE API error (${lineResponse.status}): ${bodyText}`);
      }
      const result = await lineResponse.json().catch(() => ({}));

      return new Response(JSON.stringify({ ok: true, result }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    // Direct message sending (for custom messages)
    if (!to || !messages) {
      return new Response(JSON.stringify({ error: "to and messages are required when reservation_id is not provided" }), {
        status: 400,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
    }
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const channelAccessToken = await resolveChannelAccessTokenByLineUser(supabase, to);
    const lineResponse = await pushLineMessage(channelAccessToken, to, messages as LineMessage[]);
    if (!lineResponse.ok) {
      const bodyText = await lineResponse.text();
      throw new Error(`LINE API error (${lineResponse.status}): ${bodyText}`);
    }
    const result = await lineResponse.json().catch(() => ({}));

    return new Response(JSON.stringify({ ok: true, result }), {
      status: 200,
      headers: { ...corsHeaders, "content-type": "application/json" }
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    console.error("Error in send-line-message:", message);
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 500,
      headers: { ...corsHeaders, "content-type": "application/json" }
    });
  }
});

