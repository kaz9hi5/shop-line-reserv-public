/**
 * Get client IP address using external API service
 * Uses ipify.org as the primary service
 */
const IP_FETCH_TIMEOUT_MS = 6000;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function getClientIp(): Promise<string> {
  try {
    // Primary service: ipify.org
    const response = await fetchWithTimeout(
      "https://api.ipify.org?format=json",
      {
        method: "GET",
        headers: {
          Accept: "application/json"
        }
      },
      IP_FETCH_TIMEOUT_MS
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch IP: ${response.statusText}`);
    }

    const data = await response.json();
    return data.ip;
  } catch (error) {
    // Fallback to alternative service
    try {
      const fallbackResponse = await fetchWithTimeout(
        "https://api64.ipify.org?format=json",
        {
          method: "GET",
          headers: {
            Accept: "application/json"
          }
        },
        IP_FETCH_TIMEOUT_MS
      );

      if (!fallbackResponse.ok) {
        throw new Error(`Fallback service also failed: ${fallbackResponse.statusText}`);
      }

      const fallbackData = await fallbackResponse.json();
      return fallbackData.ip;
    } catch (fallbackError) {
      throw new Error(
        `Failed to detect IP address: ${error instanceof Error ? error.message : "Unknown error"}`
      );
    }
  }
}

