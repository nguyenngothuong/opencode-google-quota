/**
 * OpenCode Google/Antigravity Quota Plugin
 *
 * Registers a "google_quota" tool that fetches quota information
 * from Google Antigravity API (Gemini models via Google OAuth).
 *
 * Works with opencode-google-antigravity-auth plugin authentication.
 */

import type { Hooks } from "@opencode-ai/plugin";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

// ============ CONSTANTS ============

const GOOGLE_CLIENT_ID = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
const GOOGLE_CLIENT_SECRET = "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";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const QUOTA_API_URL = "https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels";
const LOAD_PROJECT_URL = "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist";
const USER_AGENT = "antigravity/1.11.5 windows/amd64";

// ============ TYPES ============

interface GoogleAuth {
  type: "oauth";
  refresh: string; // Format: "refresh_token|project_id"
  access: string;
  expires: number;
}

interface AuthFile {
  google?: GoogleAuth;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

interface QuotaInfo {
  remainingFraction: number;
  resetTime: string;
}

interface ModelInfo {
  displayName: string;
  quotaInfo?: QuotaInfo;
  supportsThinking?: boolean;
  recommended?: boolean;
}

interface QuotaAPIResponse {
  models: Record<string, ModelInfo>;
}

interface LoadProjectResponse {
  cloudaicompanionProject?: string;
  currentTier?: {
    id: string;
    name: string;
  };
}

interface QuotaResult {
  success: boolean;
  error?: string;
  tier?: string;
  projectId?: string;
  models?: Array<{
    name: string;
    displayName: string;
    remainingPercent: number;
    usedPercent: number;
    resetTime: string;
    resetIn: string;
  }>;
}

// ============ HELPER FUNCTIONS ============

function getAuthFilePath(): string {
  const platform = os.platform();
  if (platform === "win32") {
    return path.join(os.homedir(), ".local", "share", "opencode", "auth.json");
  } else if (platform === "darwin") {
    const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
    return path.join(xdgData, "opencode", "auth.json");
  } else {
    const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
    return path.join(xdgData, "opencode", "auth.json");
  }
}

function readAuthFile(): AuthFile | null {
  const authPath = getAuthFilePath();
  try {
    if (!fs.existsSync(authPath)) {
      return null;
    }
    const content = fs.readFileSync(authPath, "utf-8");
    return JSON.parse(content);
  } catch {
    return null;
  }
}

function parseRefreshToken(refresh: string): { refreshToken: string; projectId: string } {
  const parts = refresh.split("|");
  return {
    refreshToken: parts[0],
    projectId: parts[1] || "",
  };
}

async function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token refresh failed: ${response.status} - ${error}`);
  }

  return response.json();
}

async function fetchProjectInfo(accessToken: string): Promise<LoadProjectResponse | null> {
  try {
    const response = await fetch(LOAD_PROJECT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        metadata: {
          ideType: "IDE_UNSPECIFIED",
          platform: "PLATFORM_UNSPECIFIED",
          pluginType: "GEMINI",
        },
      }),
    });

    if (!response.ok) {
      return null;
    }

    return response.json();
  } catch {
    return null;
  }
}

async function fetchQuota(accessToken: string, projectId: string): Promise<QuotaAPIResponse> {
  const response = await fetch(QUOTA_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "User-Agent": USER_AGENT,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      project: projectId || undefined,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Quota fetch failed: ${response.status} - ${error}`);
  }

  return response.json();
}

function formatResetTime(resetTimeISO: string): string {
  if (!resetTimeISO) return "N/A";

  try {
    const resetDate = new Date(resetTimeISO);
    const now = new Date();
    const diffMs = resetDate.getTime() - now.getTime();

    if (diffMs <= 0) return "now";

    const totalMinutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;

    if (days > 0) {
      return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
    } else if (hours > 0) {
      return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    } else {
      return `${Math.max(1, minutes)}m`;
    }
  } catch {
    return "N/A";
  }
}

// ============ MAIN QUOTA FUNCTION ============

export async function getGoogleQuota(): Promise<QuotaResult> {
  // 1. Read auth file
  const authFile = readAuthFile();
  if (!authFile?.google) {
    return {
      success: false,
      error: "Google auth not found. Please run: opencode auth login (select Google provider)",
    };
  }

  const googleAuth = authFile.google;
  const { refreshToken, projectId: storedProjectId } = parseRefreshToken(googleAuth.refresh);

  // 2. Check if token needs refresh
  let accessToken = googleAuth.access;
  const isExpired = Date.now() > googleAuth.expires - 60000; // 1 minute buffer

  if (isExpired) {
    try {
      const tokenResponse = await refreshAccessToken(refreshToken);
      accessToken = tokenResponse.access_token;
    } catch (error) {
      return {
        success: false,
        error: `Failed to refresh token: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  // 3. Fetch project info (for tier and project ID)
  const projectInfo = await fetchProjectInfo(accessToken);
  const projectId = storedProjectId || projectInfo?.cloudaicompanionProject || "";
  const tier = projectInfo?.currentTier?.name || "Unknown";

  // 4. Fetch quota
  try {
    const quotaResponse = await fetchQuota(accessToken, projectId);

    // 5. Parse models - only Gemini and Claude models with quota info
    const models: QuotaResult["models"] = [];

    for (const [name, info] of Object.entries(quotaResponse.models)) {
      // Filter to only include main models with quota
      if (!info.quotaInfo) continue;
      if (!name.includes("gemini") && !name.includes("claude")) continue;

      const remainingPercent = Math.round(info.quotaInfo.remainingFraction * 100);
      const usedPercent = 100 - remainingPercent;

      models.push({
        name,
        displayName: info.displayName,
        remainingPercent,
        usedPercent,
        resetTime: info.quotaInfo.resetTime,
        resetIn: formatResetTime(info.quotaInfo.resetTime),
      });
    }

    // Sort: Gemini first, then Claude, then by name
    models.sort((a, b) => {
      const aIsGemini = a.name.includes("gemini");
      const bIsGemini = b.name.includes("gemini");
      if (aIsGemini && !bIsGemini) return -1;
      if (!aIsGemini && bIsGemini) return 1;
      return a.name.localeCompare(b.name);
    });

    return {
      success: true,
      tier,
      projectId,
      models,
    };
  } catch (error) {
    return {
      success: false,
      error: `Failed to fetch quota: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

// ============ FORMAT OUTPUT ============

export function formatQuotaOutput(result: QuotaResult): string {
  if (!result.success) {
    return `Error: ${result.error}`;
  }

  const lines: string[] = [];

  lines.push(`Google/Antigravity Quota`);
  lines.push(`========================`);
  lines.push(`Tier: ${result.tier}`);
  if (result.projectId) {
    lines.push(`Project: ${result.projectId}`);
  }
  lines.push("");

  if (!result.models || result.models.length === 0) {
    lines.push("No quota information available.");
    return lines.join("\n");
  }

  // Group by type
  const geminiModels = result.models.filter((m) => m.name.includes("gemini"));
  const claudeModels = result.models.filter((m) => m.name.includes("claude"));

  if (geminiModels.length > 0) {
    lines.push("Gemini Models:");
    for (const model of geminiModels) {
      const bar = createProgressBar(model.remainingPercent);
      lines.push(`  ${model.displayName}`);
      lines.push(`    ${bar} ${model.remainingPercent}% remaining`);
      lines.push(`    Resets in: ${model.resetIn}`);
    }
    lines.push("");
  }

  if (claudeModels.length > 0) {
    lines.push("Claude Models (via Antigravity):");
    for (const model of claudeModels) {
      const bar = createProgressBar(model.remainingPercent);
      lines.push(`  ${model.displayName}`);
      lines.push(`    ${bar} ${model.remainingPercent}% remaining`);
      lines.push(`    Resets in: ${model.resetIn}`);
    }
  }

  return lines.join("\n");
}

function createProgressBar(percent: number, width: number = 20): string {
  const filled = Math.round((percent / 100) * width);
  const empty = width - filled;
  return `[${"=".repeat(filled)}${" ".repeat(empty)}]`;
}

// ============ PLUGIN EXPORT ============

export default function googleQuotaPlugin(): Hooks {
  return {
    name: "opencode-google-quota",
    tool: [
      {
        name: "google_quota",
        description:
          "Check your Google/Antigravity subscription quota usage for Gemini and Claude models. Shows remaining quota percentage and reset times.",
        parameters: {},
        async execute() {
          const result = await getGoogleQuota();
          return formatQuotaOutput(result);
        },
      },
    ],
  };
}
