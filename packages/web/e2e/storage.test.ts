import { expect, test } from "@playwright/test";

test("the first run stores the browser's answer on persistence", async ({
  page,
}) => {
  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string>((resolve, reject) => {
            const open = indexedDB.open("sortpile");
            // The app has not made the database yet: leave that to it.
            open.onupgradeneeded = () => open.transaction?.abort();
            open.onerror = () => resolve("no database");
            open.onsuccess = () => {
              const get = open.result
                .transaction("meta")
                .objectStore("meta")
                .get("persisted");
              get.onerror = () => reject(get.error);
              get.onsuccess = () => {
                open.result.close();
                resolve(typeof get.result);
              };
            };
          }),
      ),
    )
    .toBe("boolean");
});
