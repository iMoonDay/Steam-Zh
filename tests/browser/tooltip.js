import assert from "node:assert/strict";

export async function testTooltip(ui, picker) {
  const tip = ui.getByRole("tooltip");
  const long = "查询失败\n" + "x".repeat(2400) + "\n错误详情末尾";
  for (const width of [390, 1200]) {
    await ui.setViewportSize({ width, height: 640 });
    await picker.hover();
    await tip.waitFor();
    assert.equal(
      await tip.textContent(),
      await picker.getAttribute("data-tip"),
    );
    await ui.keyboard.press("Escape");
    await tip.waitFor({ state: "hidden" });
    const status = ui.locator("#rows .tag").first();
    await status.evaluate((node, text) => (node.dataset.tip = text), long);
    await status.hover();
    await tip.waitFor();
    assert.equal(await tip.textContent(), long);
    assert.ok(
      await tip.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return (
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight &&
          node.scrollWidth <= node.clientWidth &&
          node.scrollHeight > node.clientHeight
        );
      }),
    );
    await tip.hover();
    await ui.mouse.wheel(0, 5000);
    await ui.waitForFunction(() => {
      const tip = document.querySelector("#tooltip:popover-open");
      return tip && tip.scrollTop + tip.clientHeight >= tip.scrollHeight - 1;
    });
    await ui.mouse.move(1, 1);
    await tip.waitFor({ state: "hidden" });
    await status.evaluate((node) => (node.dataset.tip = ""));
  }
  console.log(
    "Source and long error tooltips, viewport, scrolling and dismissal OK",
  );
}
