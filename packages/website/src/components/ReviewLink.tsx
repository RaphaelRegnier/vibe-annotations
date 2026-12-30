'use client'

import { useStoreLinks } from '@/lib/store-links'

export default function ReviewLink() {
  const { reviews } = useStoreLinks()
  return (
    <a
      href={reviews}
      target="_blank"
      rel="noopener noreferrer"
      className="block px-3 py-2 text-xs text-white/60 hover:text-white/80 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors leading-relaxed"
    >
      Enjoying Vibe Annotations? <span className="text-accent-pink font-medium">Leave a review</span>
    </a>
  )
}
