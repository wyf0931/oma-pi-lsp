import { resolve } from "node:path";
import type {
  ExtensionContext,
  ToolDefinition,
} from "@mariozechner/pi-coding-agent";
import { StringEnum } from "@mariozechner/pi-ai";
import { Type } from "@sinclair/typebox";
import { clampLimit, loadConfig, matchServer } from "./config.js";
import type {
  CompletionItem,
  CompletionList,
  ExtensionConfig,
  ResolvedSymbolLocation,
  SymbolAction,
} from "./types.js";
import { LspServerManager } from "./server-manager.js";

const codeSymbolsParameters = Type.Object({
  action: StringEnum([
    "search",
    "definitions",
    "references",
    "hover",
    "completion",
  ] as const),
  name: Type.Optional(
    Type.String({
      description:
        "Symbol name or search query (required for search/definitions/references)",
    }),
  ),
  filePath: Type.Optional(
    Type.String({
      description: "File path used for server selection and symbol resolution",
    }),
  ),
  language: Type.Optional(
    Type.String({ description: "Language override for server selection" }),
  ),
  serverId: Type.Optional(
    Type.String({ description: "Explicit LSP server id from .pi/lsp.json" }),
  ),
  position: Type.Optional(
    Type.Object(
      {
        line: Type.Number(),
        character: Type.Number(),
      },
      {
        description:
          "Position in the file (0-based line and character). Required for hover and completion actions.",
      },
    ),
  ),
  includeSource: Type.Optional(
    Type.Boolean({ description: "Include source code snippets in results" }),
  ),
  limit: Type.Optional(
    Type.Number({ description: "Maximum number of results to return" }),
  ),
});

type CodeSymbolsParams = {
  action: SymbolAction;
  name?: string;
  filePath?: string;
  language?: string;
  serverId?: string;
  position?: { line: number; character: number };
  includeSource?: boolean;
  limit?: number;
};

interface SourceExtractor {
  expandSymbolSource(
    location: ResolvedSymbolLocation,
    serverTreeSitterLanguage: string | undefined,
  ): Promise<string | undefined>;
}

function normalizeQuery(query: string): string {
  if (!query.includes("*") && !query.includes("?")) {
    return `*${query}*`;
  }
  return query;
}

function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

function formatLocation(location: ResolvedSymbolLocation): string {
  return `${location.path}:${location.range.start.line + 1}:${location.range.start.character + 1}`;
}

function formatResultBlock(location: ResolvedSymbolLocation): string {
  let line = `- ${location.name} -> ${formatLocation(location)}`;
  if (location.containerName) {
    line += ` (${location.containerName})`;
  }
  if (location.source) {
    line += `\n\`\`\`\n${location.source}\n\`\`\``;
  }
  return line;
}

function formatCompletionItem(item: CompletionItem): string {
  let line = `- ${item.label}`;
  if (item.detail) {
    line += ` — ${item.detail}`;
  }
  if (item.documentation) {
    const doc =
      typeof item.documentation === "string"
        ? item.documentation
        : item.documentation.value;
    line += `\n  ${doc}`;
  }
  return line;
}

async function attachSource(
  locations: ResolvedSymbolLocation[],
  includeSource: boolean | undefined,
  sourceExtractor: SourceExtractor,
  serverTreeSitterLanguage: string | undefined,
): Promise<ResolvedSymbolLocation[]> {
  if (!includeSource) {
    return locations;
  }
  const result: ResolvedSymbolLocation[] = [];
  for (const location of locations) {
    const source = await sourceExtractor.expandSymbolSource(
      location,
      serverTreeSitterLanguage,
    );
    result.push({ ...location, source });
  }
  return result;
}

async function findDocumentSymbolCandidate(
  config: ExtensionConfig,
  manager: LspServerManager,
  cwd: string,
  params: CodeSymbolsParams,
): Promise<{
  candidate: ResolvedSymbolLocation;
  treeSitterLanguage: string | undefined;
}> {
  if (!params.filePath) {
    throw new Error(`${params.action} requires filePath`);
  }
  if (!params.name) {
    throw new Error(`${params.action} requires name`);
  }
  const absolutePath = resolve(cwd, params.filePath);
  const { client, match } = await manager.getClient(config, cwd, {
    filePath: absolutePath,
    language: params.language,
    serverId: params.serverId,
  });
  const candidates = await client.documentSymbols(absolutePath);
  const matcher = wildcardToRegExp(normalizeQuery(params.name));
  const candidate = candidates.find((item) => matcher.test(item.name));
  if (!candidate) {
    throw new Error(
      `No document symbol matching "${params.name}" found in ${params.filePath}`,
    );
  }
  return { candidate, treeSitterLanguage: match.server.treeSitterLanguage };
}

export function createCodeSymbolsTool(
  manager: LspServerManager,
  sourceExtractor: SourceExtractor,
): ToolDefinition<
  typeof codeSymbolsParameters,
  { serverId: string; rootPath: string; count: number }
> {
  return {
    name: "code_symbols",
    label: "Code Symbols",
    description:
      "Search symbols, resolve definitions/references, get hover info, and retrieve completions through configured LSP servers.",
    promptSnippet:
      "Search code symbols, definitions, references, hover info, and completions using project-configured LSP servers.",
    promptGuidelines: [
      "Use code_symbols for semantic symbol lookup before falling back to grep-based code search.",
      "Partial names work: searching 'run' matches 'runTask'. For definitions and references, use wildcards (* and ?) for finer control like 'run*' (prefix) or '*Task' (suffix).",
      "Pass includeSource only when the source snippet is needed, to keep context compact.",
      "Use hover action to get type information and documentation for a symbol at a specific position.",
      "Use completion action to get code completions at a specific cursor position in a file.",
    ],
    parameters: codeSymbolsParameters,
    async execute(
      _toolCallId,
      params,
      _signal,
      _onUpdate,
      ctx: ExtensionContext,
    ) {
      const config = loadConfig(ctx.cwd);
      const limit = clampLimit(config, params.limit);

      // --- search action ---
      if (params.action === "search") {
        if (!params.name) {
          throw new Error("search requires name");
        }
        const selection = matchServer(config, ctx.cwd, {
          filePath: params.filePath,
          language: params.language,
          serverId: params.serverId,
        });
        const { client } = await manager.getClient(config, ctx.cwd, {
          filePath: params.filePath,
          language: params.language,
          serverId: params.serverId,
        });
        const locations = (await client.workspaceSymbols(params.name))
          .slice(0, limit)
          .map((symbol) => client.resolveWorkspaceSymbol(symbol));
        const withSource = await attachSource(
          locations,
          params.includeSource,
          sourceExtractor,
          selection.server.treeSitterLanguage,
        );
        const text =
          withSource.length === 0
            ? `No symbols matching "${params.name}" found`
            : withSource
                .map((location) => formatResultBlock(location))
                .join("\n");
        return {
          content: [{ type: "text", text }],
          details: {
            serverId: selection.server.id,
            rootPath: selection.rootPath,
            count: withSource.length,
          },
        };
      }

      // --- definitions / references actions ---
      if (params.action === "definitions" || params.action === "references") {
        const { candidate, treeSitterLanguage } =
          await findDocumentSymbolCandidate(config, manager, ctx.cwd, params);
        const { client, match } = await manager.getClient(config, ctx.cwd, {
          filePath: params.filePath,
          language: params.language,
          serverId: params.serverId,
        });
        const resolved =
          params.action === "definitions"
            ? await client.definition(
                resolve(ctx.cwd, params.filePath!),
                candidate,
              )
            : await client.references(
                resolve(ctx.cwd, params.filePath!),
                candidate,
              );
        const withSource = await attachSource(
          resolved.slice(0, limit),
          params.includeSource,
          sourceExtractor,
          treeSitterLanguage,
        );
        const text =
          withSource.length === 0
            ? `No ${params.action} found for "${params.name}"`
            : withSource
                .map((location) => formatResultBlock(location))
                .join("\n");
        return {
          content: [{ type: "text", text }],
          details: {
            serverId: match.server.id,
            rootPath: match.rootPath,
            count: withSource.length,
          },
        };
      }

      // --- hover action ---
      if (params.action === "hover") {
        if (!params.filePath) {
          throw new Error("hover requires filePath");
        }
        if (!params.position) {
          throw new Error("hover requires position");
        }
        const absolutePath = resolve(ctx.cwd, params.filePath);
        const { client, match } = await manager.getClient(config, ctx.cwd, {
          filePath: absolutePath,
          language: params.language,
          serverId: params.serverId,
        });

        if (!client.supportsHover) {
          return {
            content: [
              {
                type: "text",
                text: `Warning: LSP server "${match.server.id}" does not advertise hover support. The server may still respond.`,
              },
            ],
            details: {
              serverId: match.server.id,
              rootPath: match.rootPath,
              count: 0,
            },
          };
        }

        const result = await client.hover(absolutePath, params.position);
        if (!result) {
          return {
            content: [
              {
                type: "text",
                text: "No hover information found at this position.",
              },
            ],
            details: {
              serverId: match.server.id,
              rootPath: match.rootPath,
              count: 0,
            },
          };
        }

        let text = "";
        if (typeof result.contents === "string") {
          text = result.contents;
        } else if (Array.isArray(result.contents)) {
          text = result.contents
            .map((c) => {
              if (typeof c === "string") return c;
              return `\`\`\`${c.language}\n${c.value}\n\`\`\``;
            })
            .join("\n");
        } else if (typeof result.contents === "object" && result.contents !== null) {
          // Single MarkupContent object: { kind, value }
          const mc = result.contents as { kind?: string; value: string };
          text = `\`\`\`${mc.kind ?? ""}\n${mc.value}\n\`\`\``;
        }

        if (result.range) {
          text += `\n\nPosition: ${absolutePath}:${result.range.start.line + 1}:${result.range.start.character + 1}`;
        }

        return {
          content: [{ type: "text", text }],
          details: {
            serverId: match.server.id,
            rootPath: match.rootPath,
            count: 1,
          },
        };
      }

      // --- completion action ---
      if (params.action === "completion") {
        if (!params.filePath) {
          throw new Error("completion requires filePath");
        }
        if (!params.position) {
          throw new Error("completion requires position");
        }
        const absolutePath = resolve(ctx.cwd, params.filePath);
        const { client, match } = await manager.getClient(config, ctx.cwd, {
          filePath: absolutePath,
          language: params.language,
          serverId: params.serverId,
        });

        if (!client.supportsCompletion) {
          return {
            content: [
              {
                type: "text",
                text: `Warning: LSP server "${match.server.id}" does not advertise completion support. The server may still respond.`,
              },
            ],
            details: {
              serverId: match.server.id,
              rootPath: match.rootPath,
              count: 0,
            },
          };
        }

        const result = await client.completion(absolutePath, params.position);
        if (!result) {
          return {
            content: [
              { type: "text", text: "No completions found at this position." },
            ],
            details: {
              serverId: match.server.id,
              rootPath: match.rootPath,
              count: 0,
            },
          };
        }

        const items: CompletionItem[] = Array.isArray(result)
          ? result
          : (result as CompletionList).items;
        const limited = items.slice(0, limit);
        const isIncomplete =
          !Array.isArray(result) && (result as CompletionList).isIncomplete;

        let text = limited.map((item) => formatCompletionItem(item)).join("\n");
        if (isIncomplete) {
          text += `\n\nNote: completion list is incomplete (server returned partial results).`;
        }
        if (limited.length < items.length) {
          text += `\n\nShowing ${limited.length} of ${items.length} completions. Use a larger limit to see more.`;
        }

        return {
          content: [{ type: "text", text }],
          details: {
            serverId: match.server.id,
            rootPath: match.rootPath,
            count: limited.length,
          },
        };
      }

      throw new Error(`Unknown action: ${params.action}`);
    },
  };
}
