import { GoogleGenAI } from '@google/genai'

// The model is configurable, but there is deliberately no fallback chain: if
// the configured model fails or runs out of quota, the scan fails with a
// friendly message instead of silently switching to another (possibly paid)
// model.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'

let client = null

export function geminiModel() {
  return (process.env.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL
}

export function isGeminiConfigured() {
  return Boolean((process.env.GEMINI_API_KEY || '').trim())
}

// Created lazily so the backend starts (and every non-scanner route works)
// even when GEMINI_API_KEY is not set. The key is only ever read here, on the
// server; it is never sent to the frontend or logged.
export function getGeminiClient() {
  if (!isGeminiConfigured()) {
    return null
  }

  if (!client) {
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() })
  }

  return client
}
