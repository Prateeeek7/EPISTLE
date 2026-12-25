import type { z } from 'zod'
export type Role = 'reader' | 'writer' | 'editor'
export type Effort = 'low' | 'medium' | 'high'
export interface Request { system: string; prompt: string; schema?: Record<string, unknown>; schemaName?: string; maxTokens: number; effort: Effort; model: string; temperature?: number; signal?: AbortSignal }
export interface Usage { input: number; output: number; costUsd: number | null }
export interface Reply { text: string; usage: Usage }
/** The only surface the rest of the application knows about a language model. */
export interface LlmProvider { readonly id: string; readonly label: string; readonly local: boolean; /** Tokens allowed per minute, where the plan is small enough to matter. */ readonly perMinute?: () => number; readonly defaults: Record<Role, string>; configured(): boolean; complete(r: Request): Promise<Reply> }
export interface ImageProvider { readonly id: string; readonly label: string; readonly defaultModel: string; configured(): boolean; draw(r: { prompt: string; model: string; signal?: AbortSignal }): Promise<{ bytes: Buffer; mime: string; usage: Usage }> }
export type Schema<T> = z.ZodType<T>

/** Errors carry provider status only, never prompt text, because they are logged and shown. */
export class AiError extends Error {
  constructor(message: string, readonly retryable = false, readonly status?: number, /** How long the provider asked us to wait. */ readonly waitMs?: number, /** Why the reply did not fit the format; worth telling the model and asking again. */ readonly misfit?: string, /** The longest reply the plan allows, when that was why it refused. */ readonly allowed?: number) { super(message); this.name = 'AiError' }
}
