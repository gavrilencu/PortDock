import { useState } from "react";
import { Bot } from "lucide-react";
import { Card, CopyButton, CopyField, IconTile, SegmentedControl } from "./ui";
import { t } from "../lib/i18n";

// Settings → API tokens: how to connect an AI agent to the MCP endpoint.

type Client = "claude-code" | "vscode" | "stdio";

export function McpCard() {
  const url = `${window.location.origin}/api/mcp`;
  const [client, setClient] = useState<Client>("claude-code");
  const configs: Record<Client, { snippet: string; hint: string }> = {
    "claude-code": {
      snippet: `claude mcp add --transport http portdock ${url} \\
  --header "Authorization: Bearer pd_…"`,
      hint: t("Run it in a terminal; the agent can then list applications, deploy, follow a deployment, read logs and roll back."),
    },
    vscode: {
      snippet: `{
  "servers": {
    "portdock": {
      "type": "http",
      "url": "${url}",
      "headers": { "Authorization": "Bearer \${input:portdock-token}" }
    }
  },
  "inputs": [
    { "id": "portdock-token", "type": "promptString", "description": "PortDock API token", "password": true }
  ]
}`,
      hint: t("Save it as .vscode/mcp.json; VS Code asks for the token once and keeps it in its secret storage."),
    },
    stdio: {
      snippet: `{
  "mcpServers": {
    "portdock": {
      "command": "pdctl",
      "args": ["mcp"],
      "env": { "PORTDOCK_URL": "${window.location.origin}", "PORTDOCK_TOKEN": "pd_…" }
    }
  }
}`,
      hint: t("For clients that start a local command (Claude Desktop, Cursor, Windsurf…): pdctl mcp passes the messages to PortDock with the token. Without env, it uses the pdctl login."),
    },
  };
  const c = configs[client];
  return (
    <Card
      title={
        <span className="flex items-center gap-2.5">
          <IconTile size="sm">
            <Bot />
          </IconTile>
          {t("AI agents (MCP)")}
        </span>
      }
      description={t("PortDock is a Model Context Protocol server: an AI agent can work with your applications through tools, with an API token. The token's scope and projects apply to every tool: a read token can only look, a deploy token can also deploy and roll back.")}
    >
      <div className="space-y-4 p-4 sm:p-5">
        <CopyField label={t("MCP endpoint (Streamable HTTP)")} value={url} />
        {/* The three choices do not fit a phone on one line: the control scrolls inside itself. */}
        <div className="scroll-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <SegmentedControl
            value={client}
            onChange={setClient}
            className="max-w-none [&>button]:normal-case"
            options={[
              { value: "claude-code", label: "Claude Code" },
              { value: "vscode", label: "VS Code" },
              { value: "stdio", label: t("Other clients (stdio)") },
            ]}
          />
        </div>
        <div>
          <div className="relative overflow-hidden rounded-lg border border-border bg-surface-2/60">
            <pre className="scroll-subtle overflow-x-auto p-3.5 pr-11 font-mono text-xs leading-relaxed">{c.snippet}</pre>
            <CopyButton value={c.snippet} className="absolute right-0 top-0 bg-surface-2 shadow-[-8px_0_8px_var(--surface-2)]" />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-subtle">{c.hint}</p>
        </div>
        <p className="border-t border-border pt-4 text-xs leading-relaxed text-subtle">
          {t("Tools: list projects, applications, databases, servers and alerts; deploy (and wait), deployment status and log, application logs, roll back, restart, back up a database. Every action an agent takes is in the audit log.")}
        </p>
      </div>
    </Card>
  );
}
