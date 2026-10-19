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
});
