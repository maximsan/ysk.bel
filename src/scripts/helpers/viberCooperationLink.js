/**
 * Partnership strip (`cooperation-banner`): Viber’s app link is `viber://` (see `cooperation.js`).
 *
 * SSR uses an HTTPS `href` only so Chromium never requests `viber://` until we know we are on a
 * phone-class client (`userAgentData.mobile` or mobile UA substring). Desktop keeps the download-page URL
 * and its `aria-label` warning. Mobile swaps `href` to the chat and drops that warning, so the link is
 * named by its visible text.
 */

function isLikelyMobileOrTabletClient() {
  if (typeof navigator.userAgentData?.mobile === 'boolean') {
    return navigator.userAgentData.mobile;
  }

  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent,
  );
}

export function initCooperationViberDesktopFallback() {
  if (!isLikelyMobileOrTabletClient()) {
    return;
  }

  const links = document.querySelectorAll(
    'a.cooperation-banner__link--viber[data-viber-app-href]',
  );

  for (const anchor of links) {
    const appHref = anchor.dataset.viberAppHref;

    if (!appHref?.startsWith('viber:')) {
      continue;
    }

    anchor.href = appHref;
    anchor.removeAttribute('aria-label');
  }
}
