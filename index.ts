// OpenCode V2 entrypoint for the pratikbin/opencode-redactor masking engine.
// The original V1 plugin in opencode-redactor.ts is kept intact and reused;
// OpenCode V2 rejects a bare function export and changed the hook API.

import { Plugin } from "@opencode/plugin"
import Redactor from "./opencode-redactor.ts"

type MaskReport = { triggered: boolean; countsByLabel: Record<string, number> }

interface RedactorInternals {
  maskSecrets: (text: unknown) => { masked: string; report: MaskReport }
  unmaskArgs: (args: unknown) => unknown
  containsUnresolvedTokens: (args: unknown) => boolean
  isWriteTool: (name: string) => boolean
}

const R = Redactor as unknown as RedactorInternals

function maskText(text: string): string {
  if (!text) return text
  try {
    return R.maskSecrets(text).masked
  } catch {
    return text
  }
}

function maskValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return maskText(value)
  if (value === null || typeof value !== "object") return value
  if (seen.has(value)) return value
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => maskValue(item, seen))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (key === "data" || key === "encrypted" || key === "mediaType") {
      out[key] = item
      continue
    }
    out[key] = maskValue(item, seen)
  }
  return out
}

function maskPart(part: any): any {
  if (!part || typeof part !== "object" || part.type === "media") return part
  if (typeof part.text === "string") return { ...part, text: maskText(part.text) }
  if (part.type === "tool-result") return { ...part, result: maskValue(part.result) }
  if (part.type === "tool-call") return { ...part, input: maskValue(part.input) }
  return part
}

export default Plugin.define({
  id: "opencode-redactor-v2",
  async setup(ctx) {
    await ctx.tool.hook("execute.after", (event) => {
      if (event.status !== "completed" || !event.result) return
      const result = event.result
      const content =
        typeof result.content === "string"
          ? maskText(result.content)
          : Array.isArray(result.content)
            ? result.content.map((item: any) =>
                item?.type === "text" && typeof item.text === "string"
                  ? { ...item, text: maskText(item.text) }
                  : item,
              )
            : result.content
      event.result = {
        ...result,
        content,
        metadata: result.metadata == null ? result.metadata : maskValue(result.metadata),
        output: result.output == null ? result.output : maskValue(result.output),
      }
    })

    await ctx.tool.hook("execute.before", (event) => {
      if (!R.isWriteTool(event.tool)) return
      if (event.input == null || typeof event.input !== "object") return
      const unmasked = R.unmaskArgs(event.input)
      if (R.containsUnresolvedTokens(unmasked)) {
        throw new Error("opencode-redactor: blocked write containing unresolvable redaction tokens")
      }
      event.input = unmasked
    })

    await ctx.session.hook("context", (event) => {
      for (let i = 0; i < event.messages.length; i++) {
        const message = event.messages[i] as any
        if (!message || !Array.isArray(message.content)) continue
        message.content = message.content.map(maskPart)
      }
      if (Array.isArray(event.system)) {
        for (let i = 0; i < event.system.length; i++) {
          const part = event.system[i] as any
          if (part?.type === "text" && typeof part.text === "string") {
            event.system[i] = { ...part, text: maskText(part.text) }
          }
        }
      }
    })
  },
})
