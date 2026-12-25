import type { Metadata } from 'next'
import './globals.css'
export const metadata: Metadata = { title: { default: 'Epistle', template: '%s · Epistle' }, description: 'Turn a WhatsApp conversation into a beautifully typeset personal book.' }
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en"><body>{children}</body></html> }
