# AGENTS.md

## Project overview

pi-lsp is a standalone extension for the pi coding agent that provides a
`code_symbols` tool backed by Language Server Protocol (LSP) processes. It
enables semantic code navigation (symbol search, definitions, references, hover,
completions) across multiple programming languages by spawning and managing LSP
subprocesses.

## Tech stack

- **Runtime**: Bun (not Node.js)
- **Language**: TypeScript (strict mode, ES2023 target, ESM)
- **Test framework**: Bun's native test runner (`bun:test`)
- **Formatter**: Prettier (default config)

## Repository layout

```
src/
  index.ts            # Extension entry point, registers tool with pi
  tool.ts             # code_symbols tool definition and request handling
  config.ts           # Configuration loading (.pi/lsp.json) and server routing
  types.ts            # Shared TypeScript type definitions
  server-manager.ts   # LSP server lifecycle management (spawn, cache, shutdown)
  lsp-client.ts       # LSP JSON-RPC client over stdio
  source-extractor.ts # Extract source snippets from symbol ranges
test/
  code-symbols.test.ts # Integration tests for the code_symbols tool
  fake-lsp-server.ts   # Mock LSP server used by tests
```

## Development commands

All commands use `bun`, not `npm` or `node`.

| Command          | Purpose                             |
| ---------------- | ----------------------------------- |
| `bun install`    | Install dependencies                |
| `bun test`       | Run tests (17 total)                |
| `bun run check`  | Type-check with `tsc --noEmit`      |
| `bun run format` | Auto-format all files with Prettier |

## Development workflow

### ⚠️ Important: branch-first policy

This project follows a **strict branch-based development workflow**. The `main`
branch is protected — no direct commits, no exceptions.

#### Rules

1. **所有开发必须在 feature/bugfix 分支上进行**
   - 新功能：`feat/xxx`（如 `feat/textDocument-formatting`）
   - Bug 修复：`fixbug/xxx`（如 `fixbug/hover-null-pointer`）
   - 文档更新：`docs/xxx`（如 `docs/api-examples`）
   - 重构：`refactor/xxx`（如 `refactor/server-manager`）
   - 其他：`chore/xxx`（如 `chore/update-deps`）

2. **`main` 分支禁止直接提交**
   - 不允许任何形式的直接提交到 `main`，包括：
     - `git commit` 直接到 `main`
     - `git push origin main`
     - 即使只是更新 README、修复拼写错误、调整格式，也必须走分支流程
   - `main` 只接收来自 PR（Pull Request）的合并

3. **开发完成后必须由用户（coder/programmer）确认**
   - 开发者完成功能/修复后，提交 PR
   - **必须等待用户（coder/programmer）审查并明确确认**
   - 用户确认后，方可合并到 `main`
   - 不允许开发者自行合并到 `main`

4. **合并前必须通过所有检查**
   - 格式化检查：`bunx prettier --check .`
   - 类型检查：`bun run check`
   - 测试：`bun test`
   - 三项全部通过后方可合并

#### 标准开发流程

```bash
# 1. 从 main 拉取最新代码
git checkout main
git pull origin main

# 2. 创建功能分支
git checkout -b feat/my-feature

# 3. 开发、提交、推送到 origin
git add -A
git commit -m "feat: description"
git push origin feat/my-feature

# 4. 创建 Pull Request → 等待用户确认 → 确认后合并
# （在 GitHub 上创建 PR，目标分支为 main）
```

#### 紧急修复流程

```bash
git checkout main
git pull origin main
git checkout -b fixbug/critical-issue
# 修复、提交、推送
git add -A
git commit -m "fix: critical issue description"
git push origin fixbug/critical-issue
# 创建 PR → 等待用户确认 → 合并
```

### 开发前检查

开始任何开发前，先确认当前分支：

```bash
git branch          # 确认不在 main 上
git status          # 确认工作区干净
```

### 合并前检查清单

- [ ] 在正确的分支上（`feat/*` / `fixbug/*` / `docs/*`）
- [ ] 格式化通过：`bunx prettier --check .`
- [ ] 类型检查通过：`bun run check`
- [ ] 测试全部通过：`bun test`
- [ ] 用户（coder/programmer）已审核确认

## Testing conventions

- Tests live in `test/` and use the `*.test.ts` suffix.
- The test suite uses a `fake-lsp-server.ts` that simulates real LSP servers
  over stdio with canned JSON-RPC responses.
- The fake server supports: initialize, workspace/symbol, documentSymbol,
  definition, references, hover, and completion requests.
- Tests create temporary workspace directories, run the tool against the fake
  server, and clean up in `afterEach`.
- When adding new functionality, add or extend tests in `test/`.

## Code style

- Prettier defaults (no config file) — run `bun run format` to auto-fix.
- TypeScript strict mode is enabled; do not weaken compiler options.
- The project uses ES modules (`"type": "module"` in package.json). Use
  `import`/`export`, not `require`.

## Dependencies

Do not add new dependencies without justification. The project is intentionally
lightweight. Key dependencies:

- `@mariozechner/pi-coding-agent` / `@mariozechner/pi-ai` — pi agent framework
- `@sinclair/typebox` — JSON schema definitions for tool parameters
- `minimatch` — glob pattern matching for LSP server file routing
