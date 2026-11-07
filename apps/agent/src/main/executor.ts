import type { AgentCommand } from '@dropallnight/shared';
import type { ChromeBridge } from './browser.js';

export interface ExecOutcome { value?: unknown; image?: string }

/**
 * Executes one server command against Chrome. The script text of an
 * `evaluate` command is passed to the page as an expression and is never
 * logged or written anywhere.
 */
export async function execute(cmd: AgentCommand, chrome: ChromeBridge): Promise<ExecOutcome> {
  switch (cmd.type) {
    case 'ping':
      return { value: 'pong' };
    case 'wait':
      await new Promise(r => setTimeout(r, Math.max(0, Math.min(cmd.ms, 120_000))));
      return {};
    case 'open-tab': {
      const page = await chrome.page(cmd.tab);
      if (cmd.url) await page.goto(cmd.url, { waitUntil: 'domcontentloaded' });
      return { value: page.url() };
    }
    case 'close-tab':
      await chrome.closeTab(cmd.tab);
      return {};
    case 'navigate': {
      const page = await chrome.page(cmd.tab);
      await page.goto(cmd.url, { waitUntil: cmd.waitUntil ?? 'domcontentloaded' });
      return { value: page.url() };
    }
    case 'url': {
      const page = await chrome.page(cmd.tab, false);
      return { value: page.url() };
    }
    case 'evaluate': {
      const page = await chrome.page(cmd.tab, false);
      const timeout = cmd.timeoutMs ?? 30_000;
      // Wrapped as one expression so Playwright sends it verbatim; no function
      // serialisation happens on this side (which also keeps bytecode builds safe).
      const expression = `(async (args) => {\n${cmd.script}\n})(${JSON.stringify(cmd.args ?? null)})`;
      const value = await Promise.race([
        page.evaluate(expression),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`evaluate ${timeout} ms içinde bitmedi.`)), timeout)),
      ]);
      return { value };
    }
    case 'click': {
      const page = await chrome.page(cmd.tab, false);
      await page.locator(cmd.selector).first().click({ timeout: cmd.timeoutMs ?? 30_000 });
      return {};
    }
    case 'fill': {
      const page = await chrome.page(cmd.tab, false);
      await page.locator(cmd.selector).first().fill(cmd.value, { timeout: cmd.timeoutMs ?? 30_000 });
      return {};
    }
    case 'select': {
      const page = await chrome.page(cmd.tab, false);
      const chosen = await page.locator(cmd.selector).first().selectOption(cmd.value, { timeout: cmd.timeoutMs ?? 30_000 });
      return { value: chosen };
    }
    case 'screenshot': {
      const page = await chrome.page(cmd.tab, false);
      const buf = await page.screenshot({ fullPage: cmd.fullPage ?? false, type: 'png' });
      return { image: buf.toString('base64') };
    }
    default: {
      const never: never = cmd;
      throw new Error('Bilinmeyen komut: ' + JSON.stringify(never));
    }
  }
}
