import type { Href, Router } from 'expo-router';

let lastLeaveAt = 0;

/** Leave a root-stack screen opened without history (push / cold start). */
export function leaveScreen(router: Router, fallback: Href = '/home') {
  const now = Date.now();
  // Ignore stacked double-taps after the first leave already fired.
  if (now - lastLeaveAt < 350) {
    return;
  }
  lastLeaveAt = now;
  if (router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(fallback);
}
