import { describe, expect, it } from "vitest";
import {
  compareLayout,
  constrain,
  fitScale,
  initialView,
  magnify,
  reframe,
} from "../../src/media/layout";

const phone = { width: 375, height: 812 };
const desktop = { width: 1100, height: 700 };

describe("comparison space", () => {
  it("keeps large previews and a visible hint of the next alternative", () => {
    for (const width of [360, 375, 768]) {
      const layout = compareLayout({ width, height: 640 }, phone, 3, false);
      if (!layout.fits) {
        expect(layout.width).toBeGreaterThan(220);
        expect((width - layout.width) / 2 - layout.gap).toBeGreaterThan(8);
      }
      expect(layout.height + (layout.fits ? 76 : 64) + 24).toBeLessThanOrEqual(640);
    }
    const layout = compareLayout(desktop, phone, 3, false);
    expect(layout.fits).toBe(true);
    expect(layout.height).toBeGreaterThanOrEqual(600);
    expect(layout.width * 3 + layout.gap * 2).toBeLessThan(desktop.width);
  });

  it("uses the reclaimed detail space on compact and desktop layouts", () => {
    for (const [width, height, expectedWidth] of [
      [320, 532, 202],
      [390, 641, 320],
      [1294, 681, 310],
    ]) {
      const strip = compareLayout({ width, height }, { width: 360, height: 618 }, 3, false);
      expect(strip.width).toBeGreaterThanOrEqual(expectedWidth - 8);
      expect(strip.height).toBeLessThanOrEqual(height - 64);
    }
    const single = compareLayout({ width: 320, height: 400 }, phone, 1, false, false);
    expect(single.height).toBeCloseTo(376);
  });

  it("allows extra room for storyboard controls", () => {
    expect(
      compareLayout(desktop, phone, 1, false).height -
        compareLayout(desktop, phone, 1, true).height,
    ).toBeCloseTo(44);
  });
});

describe("viewer coordinates", () => {
  it("holds a source point under a moving pinch center", () => {
    const zoomed = magnify(
      { ...initialView, x: -12, y: 14 },
      2,
      { x: 20, y: 80 },
      { x: 40, y: 120 },
    );
    expect(zoomed).toMatchObject({ zoom: 2, x: -24, y: -12 });
    expect(magnify(zoomed, 99, { x: 0, y: 0 }).zoom).toBe(6);
    expect(magnify(zoomed, 0, { x: 0, y: 0 }).zoom).toBe(1);
  });
  it("prevents a pan beyond the image in either orientation", () => {
    const view = { ...initialView, x: 600, y: -250, zoom: 2 };
    expect(constrain(view, phone, phone)).toMatchObject({ x: 187.5, y: -250 });
    expect(constrain({ ...view, turns: 1 }, phone, phone)).toMatchObject({ x: 187.5, y: 0 });
  });
  it("preserves the viewed detail as the target turns or the reviewer resizes", () => {
    const start = { ...initialView, x: 35, y: -80, zoom: 4 };
    const landscape = { width: 812, height: 375 };
    const turned = reframe(start, phone, phone, landscape, true);
    expect(turned).toMatchObject({ turns: 1, x: 80, y: 35, zoom: 4 });
    expect(fitScale(landscape, phone, turned.turns)).toBe(1);
    const resized = reframe(turned, phone, landscape, { width: 406, height: 187.5 });
    expect(resized).toMatchObject({ turns: 1, x: 40, y: 17.5, zoom: 4 });
  });
});
