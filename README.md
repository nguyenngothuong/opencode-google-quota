# opencode-google-quota

OpenCode plugin to check your Google/Antigravity subscription quota for Gemini and Claude models.

## Features

- View quota usage for Gemini models (2.5 Pro, 2.0 Flash, etc.)
- View quota usage for Claude models (via Antigravity)
- Shows remaining percentage and reset times
- Works as OpenCode plugin or standalone CLI
- Colored terminal output with progress bars

## Installation

### As OpenCode Plugin

1. Copy the plugin to your OpenCode plugins directory:

```bash
cp src/index.ts ~/.opencode/plugin/google-quota.ts
```

2. Add the slash command:

```bash
# Create ~/.opencode/command/gquota.md
echo "Check Google/Antigravity quota using the google_quota tool" > ~/.opencode/command/gquota.md
```

3. Authenticate with Google:

```bash
opencode auth login
# Select "Google" provider
```

### As Standalone CLI

```bash
# Run directly
node bin/cli.mjs

# Or install globally
npm install -g opencode-google-quota
gquota
```

## Usage

### In OpenCode

```
# Via slash command
/gquota

# Via natural language
> Check my Google quota
> How much Gemini quota do I have left?
```

### CLI

```bash
node bin/cli.mjs
```

Example output:

```
Google/Antigravity Quota
════════════════════════════════════════

Account
  Tier: GEMINI_1_5_PRO_AND_EXPERIMENTAL
  Project: cloudaicompanion-prod

Gemini Models
  ✅ Gemini 2.5 Pro
     [████████████████████] 100% remaining
     Resets in: 23h 45m

  ✅ Gemini 2.0 Flash
     [████████████████████] 100% remaining
     Resets in: 23h 45m

Claude Models (via Antigravity)
  ⚠️ Claude 3.5 Sonnet
     [████████░░░░░░░░░░░░] 40% remaining
     Resets in: 2d 5h

All models have healthy quota levels.
```

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                        OpenCode                                   │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │                    Plugin System                             │ │
│  │  ┌─────────────────────────────────────────────────────────┐│ │
│  │  │          opencode-google-quota Plugin                   ││ │
│  │  │                                                         ││ │
│  │  │  ┌───────────────┐    ┌───────────────────────────┐    ││ │
│  │  │  │ google_quota  │───▶│ getGoogleQuota()          │    ││ │
│  │  │  │    Tool       │    │                           │    ││ │
│  │  │  └───────────────┘    │ 1. Read auth.json         │    ││ │
│  │  │                       │ 2. Refresh token if needed│    ││ │
│  │  │                       │ 3. Fetch project info     │    ││ │
│  │  │                       │ 4. Fetch quota from API   │    ││ │
│  │  │                       │ 5. Format and return      │    ││ │
│  │  │                       └───────────────────────────┘    ││ │
│  │  └─────────────────────────────────────────────────────────┘│ │
│  └─────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌──────────────────────────────────────────────────────────────────┐
│                   Google Antigravity API                          │
│                                                                   │
│  POST cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels│
│                                                                   │
│  Response:                                                        │
│  {                                                                │
│    "models": {                                                    │
│      "gemini-2.5-pro": {                                         │
│        "displayName": "Gemini 2.5 Pro",                          │
│        "quotaInfo": {                                            │
│          "remainingFraction": 0.85,                              │
│          "resetTime": "2026-01-22T10:00:00Z"                     │
│        }                                                          │
│      }                                                            │
│    }                                                              │
│  }                                                                │
└──────────────────────────────────────────────────────────────────┘
```

## API Reference

### `getGoogleQuota()`

Fetches quota information from Google Antigravity API.

Returns:
```typescript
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
```

### `formatQuotaOutput(result: QuotaResult)`

Formats the quota result into a human-readable string.

## Authentication

This plugin uses OAuth tokens stored by `opencode-google-antigravity-auth`:

- **Auth file location**: `~/.local/share/opencode/auth.json`
- **Token format**: `refresh_token|project_id`

To authenticate:

```bash
opencode auth login
# Select Google provider and complete OAuth flow
```

## Requirements

- Node.js >= 18.0.0
- OpenCode with Google OAuth configured
- Active Google/Antigravity subscription

## Related

- [opencode-claude-quota](https://github.com/nguyenngothuong/opencode-claude-quota) - Check Claude subscription quota
- [opencode-google-antigravity-auth](https://github.com/AiHubLabs-ai/opencode-google-antigravity-auth) - Google OAuth plugin

## License

MIT
