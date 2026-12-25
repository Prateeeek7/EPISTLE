import type { NextConfig } from 'next'
const dev = process.env.NODE_ENV !== 'production'
const csp = ["default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "font-src 'self' data:", `connect-src 'self'${dev ? ' ws:' : ''}`, "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ')
const config: NextConfig = {
  transpilePackages: ['@epistle/ai', '@epistle/domain', '@epistle/press', '@epistle/server', '@epistle/story', '@epistle/whatsapp'],
  serverExternalPackages: ['@myriaddreamin/typst-ts-node-compiler', '@huggingface/transformers', 'sharp', 'postgres', 'ioredis', 'bullmq', 'pdf-lib'],
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  async headers() { return [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: csp }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' }, { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }] }] },
}
export default config
