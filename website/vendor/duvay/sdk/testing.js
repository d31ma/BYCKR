import { expect, test as base } from '@playwright/test';
import { AccessibilityScan } from './testing/accessibility-scan.js';
import { TestPage } from './testing/test-page.js';
import { TestServer } from './testing/test-server.js';
import { ProjectFile } from './tool/project-file.js';

export { expect };
export const axeSource = AccessibilityScan.source();

export const test = base.extend({
  duvayOs: ['', { option: true }],

  project: [async ({}, use) => {
    await use(ProjectFile.locate());
  }, { scope: 'worker' }],

  componentServer: [async ({ project }, use) => {
    const server = new TestServer(project);
    await server.listen();
    await use(server);
    await server.close();
  }, { scope: 'worker' }],

  mount: async ({ page, componentServer, project, duvayOs }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(componentServer.url(TestPage.path));
    await waitForComponents(page, expectedTags(project), errors);
    await page.evaluate((os) => os && document.documentElement.setAttribute('w-os', os), duvayOs);

    await use(async (html) => {
      await page.locator('#root').evaluate((root, next) => {
        root.innerHTML = next;
      }, html);
      await page.waitForTimeout(0);
      return page.locator('#root');
    });
  },

  setTheme: async ({ page }, use) => {
    await use((theme) => page.evaluate((value) => document.documentElement.setAttribute('w-theme', value), theme));
  },

  accessibilityErrors: async ({ page }, use) => {
    await use((options) => AccessibilityScan.run(page, options));
  },
});

function expectedTags(project) {
  const own = project.components.map((entry) => entry.tag);
  const copied = project.copied.flatMap((entry) => entry.defines);
  return ['w-btn', ...own, ...copied];
}

async function waitForComponents(page, tags, errors) {
  const missing = () => page.evaluate((names) => names.filter((name) => !customElements.get(name)), tags);
  await page.waitForFunction((names) => names.every((name) => customElements.get(name)), tags, { timeout: 10000 })
    .catch(async () => {
      throw new Error(`These tags did not register: ${(await missing()).join(', ')}. Page errors: ${errors.join(' | ') || 'none'}`);
    });
}

export async function recordEvents(page, selector, eventNames) {
  await page.evaluate(({ selector: targetSelector, eventNames: names }) => {
    const target = document.querySelector(targetSelector);
    target.__wRecordedEvents = [];
    names.forEach((name) => {
      target.addEventListener(name, (event) => {
        target.__wRecordedEvents.push({ type: event.type, detail: event.detail || null });
      });
    });
  }, { selector, eventNames });
}

export async function readEvents(page, selector) {
  return page.evaluate((targetSelector) => {
    return document.querySelector(targetSelector).__wRecordedEvents || [];
  }, selector);
}
