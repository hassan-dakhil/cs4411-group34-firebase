import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  auth: { currentUser: null as { uid: string } | null },
  functions: {},
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: vi.fn(() => mocks.call),
}));
vi.mock("../../src/firebase", () => ({
  functions: mocks.functions,
  auth: mocks.auth,
}));

import { httpsCallable } from "firebase/functions";
import { deleteTaskBoard } from "../../src/services/taskBoards";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.call.mockReset();
  mocks.auth.currentUser = { uid: "owner" };
});

describe("deleteTaskBoard", () => {
  test("calls the owner-checked backend with the selected group ID", async () => {
    mocks.call.mockResolvedValue({ data: { deleted: true } });
    await deleteTaskBoard("selected-board");
    expect(httpsCallable).toHaveBeenCalledWith(
      mocks.functions, "deleteTaskBoard", { timeout: 600_000 },
    );
    expect(mocks.call).toHaveBeenCalledExactlyOnceWith({ groupId: "selected-board" });
  });

  test("does not contact the server without a signed-in user", async () => {
    mocks.auth.currentUser = null;
    await expect(deleteTaskBoard("board")).rejects.toMatchObject({ code: "unauthenticated" });
    expect(mocks.call).not.toHaveBeenCalled();
  });

  test.each(["", "  ", "group/tasks"])("rejects invalid ID %j before sending", async (id) => {
    await expect(deleteTaskBoard(id)).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mocks.call).not.toHaveBeenCalled();
  });

  test("does not report success when the backend rejects a non-owner", async () => {
    const error = new Error("Only the owner can delete this board.");
    mocks.call.mockRejectedValue(error);
    await expect(deleteTaskBoard("board")).rejects.toBe(error);
  });

  test("requires an explicit deletion confirmation from the backend", async () => {
    mocks.call.mockResolvedValue({ data: { deleted: false } });
    await expect(deleteTaskBoard("board")).rejects.toThrow("Deletion could not be confirmed");
  });
});
