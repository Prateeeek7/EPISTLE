'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { api, useAction } from '@/lib/client'
export function Begin({ ai }: { ai: { label: string; local: boolean; images: string } }) {
  const [c, set] = useState({ right: false, ai: false, images: false, keep: 'forever' }), { error, pending, run } = useAction(), router = useRouter()
  const save = () => run(async () => { if (!c.right) throw new Error('Confirm that you may use this conversation before going on.'); const { id } = await api('/books', 'POST', { right: true, ai: c.ai || ai.local, images: c.images, retentionDays: c.keep === 'forever' ? null : Number(c.keep) }); router.push(`/book/${id}/conversation`) })
  return <form onSubmit={(e) => { e.preventDefault(); void save() }}>
    <div className="sect"><h2>Permission</h2><div className="stack" style={{ gap: 20 }}>
      <label className="check"><input type="checkbox" checked={c.right} onChange={(e) => set({ ...c, right: e.target.checked })} /><span><b>I took part in this conversation, or have permission to use it</b><span className="hint">Other people’s words will appear in the book. Tell them before you share it.</span></span></label>
      {ai.local ? <p className="notice">Your AI model runs on this computer, so no messages are sent anywhere.</p> : <label className="check"><input type="checkbox" checked={c.ai} onChange={(e) => set({ ...c, ai: e.target.checked })} /><span><b>Send messages to {ai.label} so the AI can read and write</b><span className="hint">Message text, names and dates are sent. Photographs, videos and voice notes never are. {ai.label === "OpenRouter" ? "Requests go only to hosts that agree not to train on them." : `How long they are kept is set by your ${ai.label} account.`} Without this you can still import, write and design a book by hand.</span></span></label>}
      <label className="check"><input type="checkbox" checked={c.images} onChange={(e) => set({ ...c, images: e.target.checked })} /><span><b>Allow AI illustrations (optional)</b><span className="hint">{ai.images} would receive a short description of an object and a mood, not your messages or photographs. Drawn ornaments are used otherwise.</span></span></label>
    </div></div>
    <div className="sect"><h2>How long to keep it</h2><label className="field"><span>Keep the original conversation</span><select value={c.keep} onChange={(e) => set({ ...c, keep: e.target.value })}><option value="forever">Until I delete it</option><option value="30">For 30 days, then delete it</option><option value="7">For 7 days, then delete it</option></select><small>Your finished book stays either way. Once the conversation is deleted, the AI can no longer rewrite passages.</small></label></div>
    {error && <p className="error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}
    <div className="sect"><span /><div><button className="btn" disabled={pending}>Continue to your conversation</button></div></div>
  </form>
}
