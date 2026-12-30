import { TtlCache } from "./TtlCache";

describe("TtlCache", () => {
  let time: number;
  let cache: TtlCache;

  beforeEach(() => {
    time = 1_000;
    cache = new TtlCache(() => time);
  });

  it("returns cached value within ttl", async () => {
    const load = jest.fn().mockResolvedValue("a");

    await expect(cache.getOrLoad("k", 100, load)).resolves.toBe("a");
    time += 99;
    await expect(cache.getOrLoad("k", 100, load)).resolves.toBe("a");

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reloads after ttl", async () => {
    const load = jest.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("b");

    await cache.getOrLoad("k", 100, load);
    time += 100;

    await expect(cache.getOrLoad("k", 100, load)).resolves.toBe("b");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not cache rejected loads", async () => {
    const load = jest.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("ok");

    await expect(cache.getOrLoad("k", 100, load)).rejects.toThrow("boom");

    await expect(cache.getOrLoad("k", 100, load)).resolves.toBe("ok");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("concurrent misses share one load", async () => {
    let resolveLoad: (value: string) => void = () => undefined;
    const load = jest.fn(() => new Promise<string>((resolve) => (resolveLoad = resolve)));

    const first = cache.getOrLoad("k", 100, load);
    const second = cache.getOrLoad("k", 100, load);
    resolveLoad("shared");

    await expect(Promise.all([first, second])).resolves.toEqual(["shared", "shared"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps keys separate and clear drops entries", async () => {
    const load = jest.fn().mockResolvedValue("v");

    await cache.getOrLoad("a", 100, load);
    await cache.getOrLoad("b", 100, load);
    cache.clear();
    await cache.getOrLoad("a", 100, load);

    expect(load).toHaveBeenCalledTimes(3);
  });

  it("retains at most the default bound and evicts the oldest entry", async () => {
    const bounded = new TtlCache(() => time);
    const loads = Array.from({ length: 501 }, (_, index) =>
      jest.fn().mockResolvedValue(`value-${index}`)
    );

    for (let index = 0; index < 501; index++) {
      await bounded.getOrLoad(`key-${index}`, 100, loads[index]);
    }
    await bounded.getOrLoad("key-1", 100, loads[1]);
    await bounded.getOrLoad("key-0", 100, loads[0]);

    expect(loads[1]).toHaveBeenCalledTimes(1);
    expect(loads[0]).toHaveBeenCalledTimes(2);
  });

  it("removes expired entries before retaining a new value", async () => {
    const bounded = new TtlCache(() => time, 2);
    const loadA = jest.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("a2");
    const loadB = jest.fn().mockResolvedValueOnce("b").mockResolvedValueOnce("b2");
    const loadC = jest.fn().mockResolvedValue("c");

    await bounded.getOrLoad("a", 10, loadA);
    await bounded.getOrLoad("b", 10, loadB);
    time += 10;
    await bounded.getOrLoad("c", 100, loadC);
    await bounded.getOrLoad("b", 100, loadB);
    await bounded.getOrLoad("c", 100, loadC);

    expect(loadB).toHaveBeenCalledTimes(2);
    expect(loadC).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid entry and byte bounds", () => {
    expect(() => new TtlCache(Date.now, 0)).toThrow("maxEntries must be a positive integer.");
    expect(() => new TtlCache(Date.now, 10, 0)).toThrow("maxBytes must be a positive integer.");
  });

  it("evicts oldest entries to stay within maxBytes and skips oversized single values", async () => {
    const byteBounded = new TtlCache(() => time, 100, 30);
    const loadA = jest.fn().mockResolvedValue("a".repeat(15));
    const loadB = jest.fn().mockResolvedValue("b".repeat(15));
    const loadHuge = jest.fn().mockResolvedValue("x".repeat(40));

    await byteBounded.getOrLoad("a", 100, loadA);
    await byteBounded.getOrLoad("b", 100, loadB);
    await byteBounded.getOrLoad("b", 100, loadB);
    await byteBounded.getOrLoad("a", 100, loadA);
    await byteBounded.getOrLoad("huge", 100, loadHuge);
    await byteBounded.getOrLoad("huge", 100, loadHuge);

    expect(loadB).toHaveBeenCalledTimes(1);
    expect(loadA).toHaveBeenCalledTimes(1);
    expect(loadHuge).toHaveBeenCalledTimes(2);

    const loadC = jest.fn().mockResolvedValue("c".repeat(15));
    await byteBounded.getOrLoad("c", 100, loadC);
    await byteBounded.getOrLoad("a", 100, loadA);
    expect(loadA).toHaveBeenCalledTimes(2);
  });
});
