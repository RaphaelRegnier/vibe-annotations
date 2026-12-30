'use client'

import { useEffect, useState } from 'react'

const CHROME_STORE_URL =
  'https://chromewebstore.google.com/detail/gkofobaeeepjopdpahbicefmljcmpeof?utm_source=item-share-cb'
// No locale in the path: Mozilla redirects to the visitor's language.
const FIREFOX_ADDONS_URL = 'https://addons.mozilla.org/firefox/addon/vibe-annotations/'

// The store for the visitor's browser. The add-on is desktop only, so Firefox
// for Android gets the Chrome link like everyone else.
export function useStoreUrl() {
  const [url, setUrl] = useState(CHROME_STORE_URL)
  useEffect(() => {
    if (/Firefox\//.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) setUrl(FIREFOX_ADDONS_URL)
  }, [])
  return url
}
