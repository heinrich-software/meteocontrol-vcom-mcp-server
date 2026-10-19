import { abortableSleep, createAbortError, isAbortError, raceAbort, throwIfAborted } from "./abort";

describe("abort helpers", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("creates an AbortError with a fixed message", () => {
    const error = createAbortError();
    expect(error.name).toBe("AbortError");
    expect(error.message).toBe("Request cancelled.");
  });

  it("recognizes abort and axios cancel errors only", () => {
    expect(isAbortError(createAbortError())).toBe(true);
    expect(isAbortError({ name: "CanceledError" })).toBe(true);
    expect(isAbortError({ code: "ERR_CANCELED" })).toBe(true);
    expect(isAbortError(new Error("x"))).toBe(false);
    expect(isAbortError(null)).toBe(false);
    expect(isAbortError("AbortError")).toBe(false);
  });

  it("throwIfAborted throws only for an aborted signal", () => {
    const controller = new AbortController();
    expect(() => throwIfAborted(undefined)).not.toThrow();
    expect(() => throwIfAborted(controller.signal)).not.toThrow();
    controller.abort();
    expect(() => throwIfAborted(controller.signal)).toThrow("Request cancelled.");
  });

  it("abortableSleep resolves after the delay and removes its listener", async () => {
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    const sleep = abortableSleep(100, controller.signal);
    await jest.advanceTimersByTimeAsync(100);
    await expect(sleep).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("abortableSleep resolves at once for a non-positive delay", async () => {
    await expect(abortableSleep(0)).resolves.toBeUndefined();
    await expect(abortableSleep(-5)).resolves.toBeUndefined();
  });

  it("abortableSleep rejects and clears its timer on abort", async () => {
    const controller = new AbortController();
    const sleep = abortableSleep(1000, controller.signal);
    const assertion = expect(sleep).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
    expect(jest.getTimerCount()).toBe(0);
  });

  it("raceAbort passes the result through without a signal", async () => {
    await expect(raceAbort(Promise.resolve(1))).resolves.toBe(1);
  });

  it("raceAbort rejects at once for an aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      raceAbort(Promise.reject(new Error("late")), controller.signal)
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("raceAbort forwards the value or the error and removes its listener", async () => {
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    await expect(raceAbort(Promise.resolve("ok"), controller.signal)).resolves.toBe("ok");
    await expect(raceAbort(Promise.reject(new Error("boom")), controller.signal)).rejects.toThrow(
      "boom"
    );
    expect(remove).toHaveBeenCalledTimes(2);
  });
});
