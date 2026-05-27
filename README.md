# oma-pi-lsp

Standalone [pi coding agent](https://github.com/badlogic/pi-mono) extension that adds a `code_symbols` tool backed by project-configured Language Server Protocol (LSP) processes.

A fork of [jtepe/pi-lsp](https://github.com/jtepe/pi-lsp) with extended capabilities.

---

## Status

| Capability                   | Status | Description                                               |
| ---------------------------- | ------ | --------------------------------------------------------- |
| `textDocument/definition`    | ✅     | Go to definition                                          |
| `textDocument/references`    | ✅     | Find references                                           |
| `workspace/symbol`           | ✅     | Symbol search across workspace                            |
| `textDocument/hover`         | ✅     | **New** — type info and documentation at cursor           |
| `textDocument/completion`    | ✅     | **New** — code completion suggestions                     |
| LSP capability detection     | ✅     | **New** — warns when a server doesn't advertise a feature |
| Tree-sitter source expansion | 🚧     | Planned                                                   |
| Auto-install LSP servers     | 🚧     | Planned                                                   |
| Health check / keepalive     | 🚧     | Planned                                                   |

---

## Quick start

```bash
git clone git@github.com:ohmyscott/oma-pi-lsp.git
cd oma-pi-lsp
bun install
```

Load it in pi:

```bash
pi --extension /path/to/oma-pi-lsp/src/index.ts
```

Or point pi at the package directory:

```bash
pi --extension /path/to/oma-pi-lsp
```

---

## Configuration

Create `.pi/lsp.json` in the target workspace:

```json
{
  "defaultLimit": 25,
  "maxLimit": 100,
  "servers": [
    {
      "id": "ts",
      "name": "TypeScript",
      "languages": ["typescript", "javascript"],
      "fileGlobs": ["src/**/*.ts", "src/**/*.tsx", "test/**/*.ts"],
      "rootMarkers": ["package.json", "tsconfig.json"],
      "command": {
        "command": "vtsls",
        "args": ["--stdio"]
      }
    },
    {
      "id": "py",
      "name": "Python (pyright)",
      "languages": ["python"],
      "fileGlobs": ["src/**/*.py", "tests/**/*.py"],
      "rootMarkers": ["pyproject.toml", "setup.py"],
      "command": {
        "command": "pyright-langserver",
        "args": ["--stdio"]
      }
    },
    {
      "id": "rust",
      "name": "rust-analyzer",
      "languages": ["rust"],
      "fileGlobs": ["src/**/*.rs"],
      "rootMarkers": ["Cargo.toml"],
      "command": {
        "command": "rust-analyzer"
      }
    }
  ]
}
```

### Configuration fields

| Field          | Required | Description                               |
| -------------- | -------- | ----------------------------------------- |
| `servers`      | ✅       | Non-empty array of LSP server definitions |
| `defaultLimit` | ❌       | Default result limit (default: `25`)      |
| `maxLimit`     | ❌       | Maximum result limit (default: `100`)     |
| `eagerInit`    | ❌       | Pre-warm all LSP servers on session start |

### Server fields

| Field                   | Required | Description                                                        |
| ----------------------- | -------- | ------------------------------------------------------------------ |
| `id`                    | ❌       | Stable identifier (auto-generated if omitted: `server-1`, etc.)    |
| `name`                  | ❌       | Human-readable label                                               |
| `languages`             | ❌       | Language filter for routing (`["typescript"]`, `["python"]`, etc.) |
| `fileGlobs`             | ❌       | Minimatch glob patterns for file-based routing                     |
| `rootMarkers`           | ❌       | Files/dirs used to find workspace root (e.g., `["package.json"]`)  |
| `command.command`       | ✅       | Executable to spawn                                                |
| `command.args`          | ❌       | CLI argument array                                                 |
| `command.env`           | ❌       | Environment variable overrides                                     |
| `initializationOptions` | ❌       | LSP `initialize` payload                                           |
| `trace`                 | ❌       | LSP trace level: `"off"`, `"messages"`, `"verbose"`                |
| `treeSitterLanguage`    | ❌       | Reserved for tree-sitter expansion                                 |

Configuration can also be placed in `~/.pi/lsp.json` or `~/.pi/lsp.jsonc` (global fallback). Global and local configs are merged automatically — local servers take precedence over global ones with the same `id`.

---

## Tool API

The extension registers one tool:

### `code_symbols`

#### Parameters

| Parameter       | Required                                    | Description                                                                    |
| --------------- | ------------------------------------------- | ------------------------------------------------------------------------------ |
| `action`        | ✅                                          | One of: `"search"`, `"definitions"`, `"references"`, `"hover"`, `"completion"` |
| `name`          | For search/definitions/references           | Symbol name or wildcard pattern (`*` and `?` supported)                        |
| `filePath`      | For definitions/references/hover/completion | Relative file path                                                             |
| `position`      | For hover/completion                        | `{ line: number, character: number }` — 0-based cursor position                |
| `language`      | ❌                                          | Override language detection                                                    |
| `serverId`      | ❌                                          | Explicit LSP server id from `.pi/lsp.json`                                     |
| `includeSource` | ❌                                          | Include source code snippet in results                                         |
| `limit`         | ❌                                          | Max results (capped by `maxLimit` config)                                      |

---

#### Actions in detail

##### `search` — Workspace symbol search

Searches for symbols across all files in the workspace. Partial names are auto-wildcarded (searching `"run"` matches `"runTask"`). Use explicit `*` and `?` for prefix/suffix matching.

```text
code_symbols action="search", name="run", filePath="src/app.ts"
code_symbols action="search", name="*Task", filePath="src/app.ts"
```

##### `definitions` — Go to definition

Requires `filePath` and `name`. Uses document symbols to locate the symbol, then resolves its definition.

```text
code_symbols action="definitions", name="runTask", filePath="src/app.ts"
```

##### `references` — Find references

Same signature as `definitions`. Returns all locations referencing the symbol.

```text
code_symbols action="references", name="runTask", filePath="src/app.ts"
```

##### `hover` — Type info and documentation **(new)**

Returns type signature, documentation, and related hover info at a specific position. Requires `filePath` and `position`.

```text
code_symbols action="hover", filePath="src/app.ts", position={ line: 0, character: 16 }
```

Example result:

````
```typescript
function runTask(): number
````

Runs the task and returns a numeric result.

Position: /Users/scott/project/src/app.ts:1:17

````

If the server doesn't advertise hover support, a warning is returned instead of an error.

##### `completion` — Code completions **(new)**

Returns a list of completion suggestions at a specific cursor position. Requires `filePath` and `position`.

```text
code_symbols action="completion", filePath="src/app.ts", position={ line: 0, character: 10 }
````

Example result:

```
- runTask — function runTask(): number
  Executes the task and returns a numeric result.
- runTaskAsync — function runTaskAsync(): Promise<number>
  Executes the task asynchronously.
- result — const result: number
```

Supports both `CompletionItem[]` and `CompletionList` (with `isIncomplete` flag). Truncated lists show a note. If the server doesn't advertise completion support, a warning is returned.

---

### Capability detection

When using `hover` or `completion`, the tool checks the LSP server's `initialize` response for `hoverProvider` and `completionProvider` flags. If the feature isn't advertised, a clear warning is included in the response instead of failing with an error.

Capability status is also included in the tool's `details` metadata for consumers that inspect it programmatically.

---

### Prompt guidelines (for AI users)

When using `code_symbols` in pi conversations:

- Use `code_symbols` for **semantic** symbol lookup before falling back to grep-based search.
- **Partial names work**: searching `"run"` matches `"runTask"`. Use `*` and `?` for finer control.
- Pass `includeSource` only when the source snippet is actually needed — keeps context compact.
- For **hover**, use it to get type information and documentation for a symbol at a specific position.
- For **completion**, use it to get code completions at a cursor position — useful for exploring available methods/properties.

---

## How it works

1. **Configuration** — Reads `.pi/lsp.json` (and `~/.pi/lsp.json` for global defaults)
2. **Server matching** — Routes requests to the best LSP server by `serverId`, `language`, or `filePath` globs
3. **Process management** — Spawns/ caches one LSP process per `(server id, workspace root)` pair
4. **LSP communication** — JSON-RPC 2.0 over stdio with full header parsing
5. **Cleanup** — All processes are shutdown gracefully on pi shutdown or extension reload

---

## Keeping up to date

This fork tracks the original [jtepe/pi-lsp](https://github.com/jtepe/pi-lsp) via the `upstream` remote:

```bash
# Fetch latest upstream changes
git fetch upstream

# Merge into local main
git checkout main
git merge upstream/main

# Resolve conflicts if any, then push
git push origin main
```

---

## Development

```bash
bun run format   # Auto-format with Prettier
bun run check    # Type-check with tsc --noEmit
bun test         # Run all 17 tests
```

All three checks run in CI. Tests use a fake stdio LSP server with canned responses.

### Test coverage

| Test                        | Action        | Verifies                              |
| --------------------------- | ------------- | ------------------------------------- |
| search routes correctly     | `search`      | Server selection by file type         |
| partial name matching       | `search`      | Auto-wildcard behavior                |
| definitions flow            | `definitions` | Document symbol → definition → source |
| references flow             | `references`  | Cross-file reference resolution       |
| hover with typescript       | `hover`       | Hover info and server dispatch        |
| hover with python           | `hover`       | Multi-language server routing         |
| hover missing position      | `hover`       | Validation error                      |
| completion with typescript  | `completion`  | Completion items and server dispatch  |
| completion with python      | `completion`  | Multi-language server routing         |
| completion missing position | `completion`  | Validation error                      |
| config tests (×7)           | —             | Config loading, merging, validation   |

---

## License

MIT
