import { redirect } from 'next/navigation'
export default async function Page({ params }: { params: Promise<{ id: string }> }) { redirect(`/book/${(await params).id}/conversation`) }
