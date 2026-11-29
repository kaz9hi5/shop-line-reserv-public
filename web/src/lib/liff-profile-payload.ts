import liff from "@line/liff";

/** LIFF getProfile の非空値だけ sync-line-profile 用 body にする */
export async function buildLiffProfilePayloadForSync(): Promise<
  { line_display_name?: string; picture_url?: string } | undefined
> {
  try {
    const liffId = process.env.NEXT_PUBLIC_RESERVE_LIFF_ID?.trim();
    if (liffId && liff.id !== liffId) {
      try {
        await liff.init({ liffId });
      } catch (initErr) {
        console.warn("[liff] init failed:", initErr);
      }
    }
    if (!liff.isLoggedIn()) return undefined;
    const profile = await liff.getProfile();
    const payload: { line_display_name?: string; picture_url?: string } = {};
    const displayName = profile.displayName?.trim();
    const pictureUrl = profile.pictureUrl?.trim();
    if (displayName) payload.line_display_name = displayName;
    if (pictureUrl) payload.picture_url = pictureUrl;
    return Object.keys(payload).length > 0 ? payload : undefined;
  } catch (err) {
    console.warn("[liff] getProfile failed:", err);
    return undefined;
  }
}

/** 予約完了ページに到達したら、LINE アプリ内のウィザードを閉じる */
export async function closeReserveLiffWindow(): Promise<void> {
  try {
    const liffId = process.env.NEXT_PUBLIC_RESERVE_LIFF_ID?.trim();
    if (!liffId) return;
    if (liff.id !== liffId) {
      await liff.init({ liffId });
    }
    if (!liff.isInClient()) return;
    liff.closeWindow();
  } catch (err) {
    console.warn("[liff] closeWindow failed:", err);
  }
}
