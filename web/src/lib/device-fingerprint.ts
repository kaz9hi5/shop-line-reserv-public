import { UAParser } from "ua-parser-js";

/**
 * Generate device fingerprint from browser information
 * This is a simple implementation - in production, consider using a more sophisticated library
 */
export function generateDeviceFingerprint(): string {
  if (typeof window === "undefined") {
    return "";
  }

  const userAgent = navigator.userAgent || "";
  const language = navigator.language || "";
  const platform = navigator.platform || "";
  const screenWidth = window.screen.width || 0;
  const screenHeight = window.screen.height || 0;
  const timezoneOffset = new Date().getTimezoneOffset();

  // Combine various browser properties
  const fingerprint = `${userAgent}|${language}|${platform}|${screenWidth}x${screenHeight}|${timezoneOffset}`;

  // Simple base64 encoding (in production, use crypto.subtle for hashing)
  try {
    return btoa(fingerprint).substring(0, 64);
  } catch {
    // Fallback if btoa is not available
    return fingerprint.substring(0, 64);
  }
}

/**
 * Browser and OS information for display
 */
export interface BrowserInfo {
  browser: string;
  os: string;
}

/**
 * Get browser and OS information from User-Agent (using ua-parser-js)
 * Returns simplified format: browser name and OS name (without versions)
 */
export function getBrowserInfo(): BrowserInfo | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const parser = new UAParser();
    const result = parser.getResult();

    return {
      browser: result.browser.name || "Unknown",
      os: result.os.name || "Unknown",
    };
  } catch (error) {
    // Fallback: parse User-Agent manually
    const userAgent = navigator.userAgent || "";
    let browser = "Unknown";
    let os = "Unknown";

    // Browser detection
    if (userAgent.includes("Chrome") && !userAgent.includes("Edg")) {
      browser = "Chrome";
    } else if (userAgent.includes("Safari") && !userAgent.includes("Chrome")) {
      browser = "Safari";
    } else if (userAgent.includes("Firefox")) {
      browser = "Firefox";
    } else if (userAgent.includes("Edg")) {
      browser = "Edge";
    }

    // OS detection
    if (userAgent.includes("Windows")) {
      os = "Windows";
    } else if (userAgent.includes("Mac OS X")) {
      os = "macOS";
    } else if (userAgent.includes("Linux")) {
      os = "Linux";
    } else if (userAgent.includes("iPhone") || userAgent.includes("iPad")) {
      os = userAgent.includes("iPad") ? "iPadOS" : "iOS";
    } else if (userAgent.includes("Android")) {
      os = "Android";
    }

    return { browser, os };
  }
}

/**
 * Decode device fingerprint to extract browser and OS information
 * Returns browser and OS names if decoding is successful
 */
export function decodeDeviceFingerprint(fingerprint: string | null): BrowserInfo | null {
  if (!fingerprint) return null;

  try {
    // Decode base64
    const decoded = atob(fingerprint);
    // Format: userAgent|language|platform|screenWidthxscreenHeight|timezoneOffset
    const parts = decoded.split("|");
    if (parts.length < 1) return null;

    const userAgent = parts[0];
    
    // Parse User-Agent to get browser and OS
    try {
      const parser = new UAParser(userAgent);
      const result = parser.getResult();

      return {
        browser: result.browser.name || "Unknown",
        os: result.os.name || "Unknown",
      };
    } catch {
      // Fallback: parse manually
      let browser = "Unknown";
      let os = "Unknown";

      if (userAgent.includes("Chrome") && !userAgent.includes("Edg")) {
        browser = "Chrome";
      } else if (userAgent.includes("Safari") && !userAgent.includes("Chrome")) {
        browser = "Safari";
      } else if (userAgent.includes("Firefox")) {
        browser = "Firefox";
      } else if (userAgent.includes("Edg")) {
        browser = "Edge";
      }

      if (userAgent.includes("Windows")) {
        os = "Windows";
      } else if (userAgent.includes("Mac OS X")) {
        os = "macOS";
      } else if (userAgent.includes("Linux")) {
        os = "Linux";
      } else if (userAgent.includes("iPhone") || userAgent.includes("iPad")) {
        os = userAgent.includes("iPad") ? "iPadOS" : "iOS";
      } else if (userAgent.includes("Android")) {
        os = "Android";
      }

      return { browser, os };
    }
  } catch {
    return null;
  }
}

