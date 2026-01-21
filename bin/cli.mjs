#!/usr/bin/env node

/**
 * OpenCode Google/Antigravity Quota CLI
 *
 * Standalone CLI tool to check Google/Antigravity quota.
 * Can be used independently of OpenCode.
 *
 * Usage:
 *   node cli.mjs
 *   gquota  (if aliased)
 */

import fs from "fs";
import path from "path";
import os from "os";

// ============ CONSTANTS ============

const GOOGLE_CLIENT_ID = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
const GOOGLE_CLIENT_SECRET = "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";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const QUOTA_API_URL = "https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels";
const LOAD_PROJECT_URL = "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist";
const USER_AGENT = "antigravity/1.11.5 windows/amd64";

// ============ COLORS ============

const colors = {
  reset: "\x1b[0m",
  bright: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  bgGreen: "\x1b[42m",
  bgYellow: "\x1b[43m",
  bgRed: "\x1b[41m",
};

// ============ HELPER FUNCTIONS ============

function getAuthFilePath() {
  const platform = os.platform();
  if (platform === "win32") {
    return path.join(os.homedir(), ".local", "share", "opencode", "auth.json");
  }
  const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(xdgData, "opencode", "auth.json");
}

function readAuthFile() {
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

function parseRefreshToken(refresh) {
  const parts = refresh.split("|");
  return {
    refreshToken: parts[0],
    projectId: parts[1] || "",
  };
}

async function refreshAccessToken(refreshToken) {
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

async function fetchProjectInfo(accessToken) {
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

async function fetchQuota(accessToken, projectId) {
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

function formatResetTime(resetTimeISO) {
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

function createProgressBar(percent, width = 20) {
  const filled = Math.round((percent / 100) * width);
  const empty = width - filled;

  let color;
  if (percent >= 70) {
    color = colors.green;
  } else if (percent >= 30) {
    color = colors.yellow;
  } else {
    color = colors.red;
  }

  return `${color}[${"█".repeat(filled)}${"░".repeat(empty)}]${colors.reset}`;
}

function getStatusEmoji(percent) {
  if (percent >= 70) return "✅";
  if (percent >= 30) return "⚠️";
  return "🔴";
}

// ============ MAIN ============

async function main() {
  console.log(`${colors.bright}${colors.blue}Google/Antigravity Quota${colors.reset}`);
  console.log(`${colors.dim}${"═".repeat(40)}${colors.reset}\n`);

  // 1. Read auth file
  const authFile = readAuthFile();
  if (!authFile?.google) {
    console.log(`${colors.red}Error: Google auth not found.${colors.reset}`);
    console.log(`\nPlease authenticate first:`);
    console.log(`  ${colors.cyan}opencode auth login${colors.reset} (select Google provider)`);
    process.exit(1);
  }

  const googleAuth = authFile.google;
  const { refreshToken, projectId: storedProjectId } = parseRefreshToken(googleAuth.refresh);

  // 2. Check if token needs refresh
  let accessToken = googleAuth.access;
  const isExpired = Date.now() > googleAuth.expires - 60000;

  if (isExpired) {
    process.stdout.write(`${colors.dim}Refreshing token...${colors.reset}`);
    try {
      const tokenResponse = await refreshAccessToken(refreshToken);
      accessToken = tokenResponse.access_token;
      console.log(` ${colors.green}OK${colors.reset}`);
    } catch (error) {
      console.log(` ${colors.red}FAILED${colors.reset}`);
      console.log(`${colors.red}Error: ${error.message}${colors.reset}`);
      process.exit(1);
    }
  }

  // 3. Fetch project info
  process.stdout.write(`${colors.dim}Fetching account info...${colors.reset}`);
  const projectInfo = await fetchProjectInfo(accessToken);
  const projectId = storedProjectId || projectInfo?.cloudaicompanionProject || "";
  const tier = projectInfo?.currentTier?.name || "Unknown";
  console.log(` ${colors.green}OK${colors.reset}`);

  console.log(`\n${colors.bright}Account${colors.reset}`);
  console.log(`  Tier: ${colors.cyan}${tier}${colors.reset}`);
  if (projectId) {
    console.log(`  Project: ${colors.dim}${projectId}${colors.reset}`);
  }

  // 4. Fetch quota
  process.stdout.write(`\n${colors.dim}Fetching quota...${colors.reset}`);
  let quotaResponse;
  try {
    quotaResponse = await fetchQuota(accessToken, projectId);
    console.log(` ${colors.green}OK${colors.reset}\n`);
  } catch (error) {
    console.log(` ${colors.red}FAILED${colors.reset}`);
    console.log(`${colors.red}Error: ${error.message}${colors.reset}`);
    process.exit(1);
  }

  // 5. Parse and display models
  const models = [];
  for (const [name, info] of Object.entries(quotaResponse.models)) {
    if (!info.quotaInfo) continue;
    if (!name.includes("gemini") && !name.includes("claude")) continue;

    models.push({
      name,
      displayName: info.displayName,
      remainingPercent: Math.round(info.quotaInfo.remainingFraction * 100),
      resetTime: info.quotaInfo.resetTime,
      resetIn: formatResetTime(info.quotaInfo.resetTime),
    });
  }

  // Sort: Gemini first, then Claude
  models.sort((a, b) => {
    const aIsGemini = a.name.includes("gemini");
    const bIsGemini = b.name.includes("gemini");
    if (aIsGemini && !bIsGemini) return -1;
    if (!aIsGemini && bIsGemini) return 1;
    return a.name.localeCompare(b.name);
  });

  // Group by type
  const geminiModels = models.filter((m) => m.name.includes("gemini"));
  const claudeModels = models.filter((m) => m.name.includes("claude"));

  if (geminiModels.length > 0) {
    console.log(`${colors.bright}${colors.magenta}Gemini Models${colors.reset}`);
    for (const model of geminiModels) {
      const bar = createProgressBar(model.remainingPercent);
      const emoji = getStatusEmoji(model.remainingPercent);
      console.log(`  ${emoji} ${model.displayName}`);
      console.log(`     ${bar} ${model.remainingPercent}% remaining`);
      console.log(`     ${colors.dim}Resets in: ${model.resetIn}${colors.reset}`);
    }
    console.log();
  }

  if (claudeModels.length > 0) {
    console.log(`${colors.bright}${colors.yellow}Claude Models (via Antigravity)${colors.reset}`);
    for (const model of claudeModels) {
      const bar = createProgressBar(model.remainingPercent);
      const emoji = getStatusEmoji(model.remainingPercent);
      console.log(`  ${emoji} ${model.displayName}`);
      console.log(`     ${bar} ${model.remainingPercent}% remaining`);
      console.log(`     ${colors.dim}Resets in: ${model.resetIn}${colors.reset}`);
    }
    console.log();
  }

  if (models.length === 0) {
    console.log(`${colors.yellow}No quota information available.${colors.reset}`);
  }

  // Summary
  const minQuota = Math.min(...models.map((m) => m.remainingPercent));
  if (minQuota < 30) {
    console.log(`${colors.red}${colors.bright}Warning: Some models are running low on quota!${colors.reset}`);
  } else if (minQuota < 70) {
    console.log(`${colors.yellow}Note: Moderate quota usage detected.${colors.reset}`);
  } else {
    console.log(`${colors.green}All models have healthy quota levels.${colors.reset}`);
  }
}

main().catch((error) => {
  console.error(`${colors.red}Unexpected error: ${error.message}${colors.reset}`);
  process.exit(1);
});
