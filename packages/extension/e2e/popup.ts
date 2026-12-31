import { expect, type BrowserContext, type CDPSession } from "@playwright/test";

/**
 * The page open under the extension's icon. Playwright doesn't count it among the context's pages, so this
 * speaks to it through the browser itself.
 */
export class Popup {
  #lastId = 0;
  readonly #session: CDPSession;
  readonly #sessionId: string;

  private constructor(session: CDPSession, sessionId: string) {
    this.#session = session;
    this.#sessionId = sessionId;
  }

  /** The popup that a click on the icon opened. */
  static async opened(context: BrowserContext): Promise<Popup> {
    const session = await context.browser()!.newBrowserCDPSession();
    let targetId = "";
    await expect(async () => {
      targetId = (await targetOf(session))!.targetId;
    }).toPass();
    const { sessionId } = await session.send("Target.attachToTarget", {
      targetId,
      flatten: false,
    });
    return new Popup(session, sessionId);
  }

  async isOpen(): Promise<boolean> {
    return (await targetOf(this.#session)) !== undefined;
  }

  async send(method: string, params: object = {}): Promise<unknown> {
    const id = ++this.#lastId;
    const answered = new Promise<{ result?: unknown; error?: object }>(
      (resolve) => {
        const listen = (event: { sessionId: string; message: string }) => {
          const message = JSON.parse(event.message) as {
            id?: number;
            result?: unknown;
            error?: object;
          };
          if (event.sessionId !== this.#sessionId || message.id !== id) return;
          this.#session.off("Target.receivedMessageFromTarget", listen);
          resolve(message);
        };
        this.#session.on("Target.receivedMessageFromTarget", listen);
      },
    );
    await this.#session.send("Target.sendMessageToTarget", {
      sessionId: this.#sessionId,
      message: JSON.stringify({ id, method, params }),
    });
    const { result, error } = await answered;
    if (error !== undefined) throw new Error(JSON.stringify(error));
    return result;
  }

  async evaluate<T>(expression: string): Promise<T> {
    const answer = (await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })) as { result: { value: T }; exceptionDetails?: object };
    if (answer.exceptionDetails !== undefined)
      throw new Error(JSON.stringify(answer.exceptionDetails));
    return answer.result.value;
  }

  /** The buttons it shows, in order, without those that can't be used. */
  buttons(): Promise<string[]> {
    return this.evaluate(
      `[...document.querySelectorAll("button:not(:disabled)")].map((b) => b.textContent.trim())`,
    );
  }

  heading(): Promise<string | undefined> {
    return this.evaluate(`document.querySelector("h1")?.textContent`);
  }

  /** What has the focus: a button's text, or a field's label. */
  focused(): Promise<string> {
    return this.evaluate(
      `document.activeElement?.ariaLabel ?? document.activeElement?.textContent.trim()`,
    );
  }

  async press(key: "ArrowDown" | "ArrowUp" | "Enter"): Promise<void> {
    const event = {
      key,
      code: key,
      windowsVirtualKeyCode: { ArrowDown: 40, ArrowUp: 38, Enter: 13 }[key],
      ...(key === "Enter" && { text: "\r" }),
    };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...event });
    // Enter may have closed it.
    if (key !== "Enter")
      await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  }

  /** Gives a field, by its label, another value, as a user who picks or types it would. */
  async fill(label: string, value: string): Promise<void> {
    await this.evaluate(`(() => {
      const field = [...document.querySelectorAll("input, select, textarea")].find(
        (field) => (field.ariaLabel ?? field.labels[0].firstChild.textContent.trim()) === ${JSON.stringify(label)});
      field.value = ${JSON.stringify(value)};
      field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    })()`);
  }

  /** Clicks the button with this text or label. */
  async click(name: string): Promise<void> {
    await this.evaluate(
      `[...document.querySelectorAll("button")].find((b) => (b.ariaLabel ?? b.textContent.trim()) === ${JSON.stringify(name)}).click()`,
    );
  }

  async type(text: string): Promise<void> {
    await this.send("Input.insertText", { text });
  }
}

async function targetOf(session: CDPSession) {
  const { targetInfos } = await session.send("Target.getTargets");
  return targetInfos.find(
    ({ type, url }) =>
      type === "page" && new URL(url).pathname === "/menu.html",
  );
}
