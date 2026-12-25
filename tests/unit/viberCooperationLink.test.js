import { afterEach, describe, expect, it, vi } from 'vitest';

import cooperation from '@data/cooperation.js';
import { switchViberLinkToChatOnPhones } from '@scripts/helpers/viberCooperationLink.js';

const viberCta = cooperation.cta.find(({ channel }) => channel === 'viber');
const WEB_HREF = viberCta.href;
const APP_HREF = viberCta.viberAppHref;
const WEB_LABEL = viberCta.ariaLabel;

function renderViberLink() {
  document.body.innerHTML = `
    <a
      class="cooperation-banner__link cooperation-banner__link--viber"
      href="${WEB_HREF}"
      data-viber-app-href="${APP_HREF}"
      aria-label="${WEB_LABEL}"
    >Написать в Viber</a>
  `;
  return document.querySelector('a');
}

function stubMobileClient(mobile) {
  vi.stubGlobal('navigator', { ...navigator, userAgentData: { mobile } });
}

describe('switchViberLinkToChatOnPhones', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('keeps the download-page link and its warning label on a computer', () => {
    const link = renderViberLink();
    stubMobileClient(false);

    switchViberLinkToChatOnPhones();

    expect(link.getAttribute('href')).toBe(WEB_HREF);
    expect(link.getAttribute('aria-label')).toBe(WEB_LABEL);
  });

  it('opens the chat on a phone and is named by its visible text', () => {
    const link = renderViberLink();
    stubMobileClient(true);

    switchViberLinkToChatOnPhones();

    expect(link.getAttribute('href')).toBe(APP_HREF);
    expect(link.hasAttribute('aria-label')).toBe(false);
  });
});
