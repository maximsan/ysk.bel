import { afterEach, describe, expect, it, vi } from 'vitest';

import { initCooperationViberDesktopFallback } from '@scripts/helpers/viberCooperationLink.js';

const WEB_HREF = 'https://www.viber.com/ru/download/';
const APP_HREF = 'viber://chat?number=375291495989';
const WEB_LABEL =
  'Написать в Viber. Откроется страница загрузки Viber; чат с усадьбой доступен в приложении на телефоне.';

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

describe('initCooperationViberDesktopFallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('keeps the download-page link and its warning label on a computer', () => {
    const link = renderViberLink();
    stubMobileClient(false);

    initCooperationViberDesktopFallback();

    expect(link.getAttribute('href')).toBe(WEB_HREF);
    expect(link.getAttribute('aria-label')).toBe(WEB_LABEL);
  });

  it('opens the chat on a phone and is named by its visible text', () => {
    const link = renderViberLink();
    stubMobileClient(true);

    initCooperationViberDesktopFallback();

    expect(link.getAttribute('href')).toBe(APP_HREF);
    expect(link.hasAttribute('aria-label')).toBe(false);
  });
});
