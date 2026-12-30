'use client'

import { useEffect, useState } from 'react'

const CHROME = {
  store: 'https://chromewebstore.google.com/detail/gkofobaeeepjopdpahbicefmljcmpeof?utm_source=item-share-cb',
  reviews: 'https://chromewebstore.google.com/detail/gkofobaeeepjopdpahbicefmljcmpeof/reviews',
}
// No locale in the path: Mozilla redirects to the visitor's language.
const FIREFOX = {
  store: 'https://addons.mozilla.org/firefox/addon/vibe-annotations/',
  reviews: 'https://addons.mozilla.org/firefox/addon/vibe-annotations/reviews/',
}

// The links for the visitor's browser. The add-on is desktop only, so Firefox
// for Android gets the Chrome links like everyone else.
export function useStoreLinks() {
  const [links, setLinks] = useState(CHROME)
  useEffect(() => {
    if (/Firefox\//.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) setLinks(FIREFOX)
  }, [])
  return links
}
