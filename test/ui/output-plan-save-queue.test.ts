import { describe, expect, test, vi } from "vitest";

import { enqueueOutputSave } from "../../src/ui/clip/output-plan-save-queue";

describe("output plan save queue", () => {
  test("propagates the current save failure so dependent actions can abort", async () => {
    const failed = enqueueOutputSave(
      Promise.resolve(),
      vi.fn().mockRejectedValue(new Error("save_failed")),
    );

    await expect(failed).rejects.toThrow("save_failed");
  });

  test("allows a later user edit to recover after an earlier save failure", async () => {
    const failed = enqueueOutputSave(
      Promise.resolve(),
      vi.fn().mockRejectedValue(new Error("save_failed")),
    );
    const recoveredSave = vi.fn().mockResolvedValue(undefined);
    const recovered = enqueueOutputSave(failed, recoveredSave);

    await expect(recovered).resolves.toBeUndefined();
    expect(recoveredSave).toHaveBeenCalledOnce();
  });
});
