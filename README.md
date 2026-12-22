# opencode-redactor-v2

An OpenCode V2 port of [pratikbin/opencode-redactor](https://github.com/pratikbin/opencode-redactor).

It masks secrets and high-entropy strings before tool results and provider-bound messages are sent to an LLM, while keeping the local session usable. The detection engine, detectors, entropy heuristics, and reversible `<REDACTED:hex14>` token registry come from the upstream project unchanged.

## Why this fork exists

Upstream is an OpenCode **V1** plugin: it exports a function that returns a map of legacy hook names (`tool.execute.after`, `experimental.chat.messages.transform`, `event`, etc.).

OpenCode V2 rejects that export with:

```text
Plugin must export a default definition with an id and an effect or setup function.
```

V2 plugin definitions use `Plugin.define({ id, setup(ctx) })` and register hooks through `ctx.tool.hook(...)` and `ctx.session.hook(...)`. This fork adds that V2 entrypoint while leaving the upstream masking code intact so it stays easy to rebase on upstream changes.

## What changed

- **Added `index.ts`** — the OpenCode V2 entrypoint, registered as plugin id `opencode-redactor-v2`.
- **Kept `opencode-redactor.ts` unchanged** — the masking engine and detectors remain upstream code. The adapter accesses the helpers upstream already attaches to the default export (`maskSecrets`, `unmaskArgs`, `containsUnresolvedTokens`, `isWriteTool`).
- **Ported the hooks needed to keep secrets out of model requests:**

  | Upstream V1 hook | V2 hook in `index.ts` | Behavior |
  | --- | --- | --- |
  | `tool.execute.after` | `ctx.tool.hook("execute.after")` | Masks completed tool output (`content` text parts, `metadata`, `output`) before the model sees it. Applies to `read`, `grep`, shell output, MCP tools, and any other tool. |
  | `tool.execute.before` | `ctx.tool.hook("execute.before")` | Restores `<REDACTED:hex14>` tokens back to original values in write/edit tool arguments; throws if unresolved tokens remain so files are not corrupted. |
  | `experimental.chat.messages.transform` | `ctx.session.hook("context")` | Masks provider-bound message text, tool-call inputs, tool results, reasoning text, and system text parts immediately before dispatch. Skips media parts. |

- **Updated package metadata** — package name `opencode-redactor-v2`, version `0.2.0`, root export points to `index.ts`.
- **Updated `index.d.ts`** for the V2 plugin definition type.

### Not ported yet

The following upstream V1 features are not included in this first V2 port:

- `chat.message` optional local-history masking (`OPENCODE_REDACTOR_MASK_LOCAL`)
- `experimental.text.complete` assistant-completion masking
- TUI event scanning (`tui.prompt.append`, `tui.command.execute`, `message.part.updated`, `session.diff`)
- JSONL audit log (`OPENCODE_REDACTOR_AUDIT_*`)

Provider-bound redaction is still applied at `session.context`, so secrets read from tools or sent in prompts are masked before the model request. As with upstream's default (`OPENCODE_REDACTOR_MASK_LOCAL=0`), persisted local session history is not rewritten.

## Install

Requires an OpenCode version with the V2 plugin API (tested with OpenCode `2.6.6` and `@opencode/plugin` `2.3.2`).

From Git:

```sh
opencode plugin add github:nezorflame/opencode-redactor-v2
```

Or add it to `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "github:nezorflame/opencode-redactor-v2"
  ]
}
```

For local development, point `plugins` at an absolute path to this directory:

```jsonc
{
  "plugins": ["/absolute/path/to/opencode-redactor-v2"]
}
```

## Behavior

- **Tool output:** secrets matched by the detector set are replaced with deterministic `<REDACTED:hex14>` tokens before tool results reach the model.
- **Provider messages:** the `session.context` hook is a last-line check on every outgoing model request.
- **Files remain safe:** write/edit tool calls get original values restored from the in-memory token registry; unresolvable tokens block the write.

The detector set is deliberately conservative (high-confidence regexes plus contextual/entropy checks). See upstream's README for the detector catalog. Common covered patterns include cloud keys, GitHub/GitLab/Slack/Stripe/OpenAI tokens, private keys, JWTs, database URLs, and assignment-like `password = "..."` values.

## Limitations

- Redaction is pattern-based and best-effort. It does not replace OpenCode `permissions` denies for secret files/paths.
- Tokens live in memory for the process lifetime; a restart forgets mappings.
- The upstream `chat.message` / audit / TUI paths listed above are not yet ported.

## Credits and license

Forked from [`pratikbin/opencode-redactor`](https://github.com/pratikbin/opencode-redactor). Original detection engine and plugin by pratikbin. MIT licensed; see `LICENSE`.
